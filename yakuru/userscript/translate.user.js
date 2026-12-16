// ==UserScript==
// @name         Yakuru
// @namespace    yakuru
// @version      0.15.79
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

// Yakuru 瀏覽器腳本。檔內分純邏輯段（可在 Node require）與瀏覽器段（含載入器）；檔尾分流。診斷不印內文、通行碼、網址。

'use strict';

// ===========================================================================
// 純邏輯段
// ===========================================================================

const VERSION = '0.15.79';
// 這一版腳本至少要搭配第幾版外殼（安裝版那一層，SHELL_VERSION）才算正常。只有「沒有新外殼就做不到」時才調高；
// 只改片段（frameProto／frameBootMain）或只改內層的版本不動它。伺服器從檔案讀這一行（/userscript/latest 的 shellNeeded），
// 設定頁據此提示「請重新安裝腳本」；寫法固定（const SHELL_NEEDED = 數字;），不要換行或改名。
// 目前是 3：第 3 版外殼在 YouTube（Trusted Types 擋 new Function）上也能執行下載版；舊外殼跑這一版在一般網站照常，
// 只是 YouTube 仍只跑安裝版，所以請使用者重裝一次（第 2 版外殼的框架啟動片段當時沒調高，併在這次一起）
const SHELL_NEEDED = 3;
const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024;
const SUBTITLE_PATH_RE = /\.ttml2(?:$|[?#])/i;
const DIAG_PREFIX = '[yakuru:diag]';
const DEFAULT_SERVER_ORIGIN = 'http://127.0.0.1:8787';
const TRANSLATE_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30 * 1000;

// 是不是字幕檔：https 且「路徑」符合 .ttml2（查詢字串裡出現 .ttml2 不算）
function isSubtitleUrl(url) {
  if (typeof url !== 'string' || !/ttml2/i.test(url)) return false;
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  return u.protocol === 'https:' && SUBTITLE_PATH_RE.test(u.pathname);
}

// fetch 的第一個參數可能是字串、URL 物件或 Request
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

// 網址去掉查詢字串與片段（字幕軌識別用；簽章通常在查詢字串）
function stripQuery(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch (_) {
    return String(url).split(/[?#]/)[0];
  }
}

// 短雜湊：FNV-1a 32 位元，回 8 位十六進位（只用來比對是否相同，不是安全用途）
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

// <p 後面接空白、> 或 / 才算（不把 <param 之類算進去）
function countParagraphs(text) {
  if (typeof text !== 'string') return 0;
  const m = text.match(/<p(?=[\s>/])/g);
  return m ? m.length : 0;
}

// 取根元素 <tt …> 上的 xml:lang；沒有回 null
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

// 第一個有文字的 <p> 的文字；都沒有回 ''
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

// 是否含中日韓文字（假名、漢字、諺文）
function hasCjk(str) {
  return typeof str === 'string' && /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(str);
}

// 從 GM_xmlhttpRequest 的 responseHeaders（原始字串）取某個標頭；沒有回 null
function getHeader(rawHeaders, name) {
  if (typeof rawHeaders !== 'string') return null;
  const want = String(name).toLowerCase();
  for (const line of rawHeaders.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === want) return line.slice(i + 1).trim();
  }
  return null;
}

// 送往本機伺服器的請求要真的並行（plans/imt-lite-speed.md 項目 A）：Tampermonkey 5.3.2 起，GM_xmlhttpRequest 帶
// redirect:'manual' 才不會把同時送出的請求排成一筆一筆；但網址完全相同的請求仍會排隊（Edge＋Tampermonkey 5.5.1 實測），
// 所以每筆再加一個不重複的 _r 查詢參數（含亂數：別的分頁同時送也不會撞到同一個網址）。伺服器路由只看路徑；_r 不影響結果（/api/settings 另外讀 claude=fresh，見 handleGetSettings）。
// 本機伺服器不會轉址：萬一收到 3xx，照一般非 2xx 回應處理（不跟隨）。
// 直接改呼叫端交來的那個選項物件（不複製）：呼叫端刻意用沒有原型的物件，複製成一般物件會失去這層保護。
// 這裡也是腳本送往伺服器的所有請求的共用出口（各功能的 sendXhr 都是 makeParallelXhr(GM_xmlhttpRequest)；外殼查新版不經這裡），
// 所以腳本相容下限（plans/imt-lite-dist-stage3.md 3a）也做在這裡：
// - 每個請求帶 X-Imt-Script: <這一版的 VERSION>
// - 功能請求（/translate/*、/write）收到 426 SCRIPT_TOO_OLD → gate.trip()；之後這一頁的功能請求不再送出，
//   直接以同一個 426 回給呼叫端（各功能照錯誤碼顯示「腳本太舊」）。/api/*、/health、查新版照常送
let parallelXhrSeq = 0;
function makeParallelXhr(raw, gate = SCRIPT_GATE) {
  return function parallelXhr(details) {
    const url = String(details.url);
    const feature = isFeatureRequestUrl(url);
    if (!details.headers) details.headers = Object.create(null);
    details.headers[SCRIPT_VERSION_HEADER] = VERSION;
    if (feature && gate.tripped()) return blockedXhr(details, gate);
    if (feature && typeof details.onload === 'function') {
      const onload = details.onload;
      details.onload = function onloadChecked(r) {
        try {
          if (r && r.status === 426) {
            const json = parseJsonSafe(r.responseText);
            if (errorCodeOf(json) === SCRIPT_TOO_OLD_CODE) gate.trip(json.error.minVersion);
          }
        } catch (_) { /* 判斷失敗照常交給呼叫端 */ }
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

// ---- 腳本相容下限（伺服器 server.js 的 MIN_SCRIPT_VERSION／FEATURE_PATHS）----
const SCRIPT_VERSION_HEADER = 'X-Imt-Script';
const SCRIPT_TOO_OLD_CODE = 'SCRIPT_TOO_OLD';

// 功能請求：路徑是 /translate/…或 /write（伺服器的 FEATURE_PATHS 全在這兩種底下）。網址解析失敗 → 不算
function isFeatureRequestUrl(url) {
  let p;
  try { p = new URL(String(url)).pathname; } catch (_) { return false; }
  return p.indexOf('/translate/') === 0 || p === WRITE_PATH;
}

// 這一頁的「腳本太舊」狀態：一旦伺服器回過 SCRIPT_TOO_OLD 就一直是 tripped（重新整理這一頁才會重來）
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

// 已經知道腳本太舊：不送，等呼叫端這一段同步程式跑完（微任務）再回一個 426 SCRIPT_TOO_OLD（和伺服器回的同一個格式）；
// 在那之前 abort() 照常可以取消（改回 onabort）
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

// 設定頁：路徑剛好是 /settings（@include 是前綴比對）
function isSettingsPage(href) {
  try {
    const u = new URL(href);
    return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.pathname === '/settings';
  } catch (_) {
    return false;
  }
}

// Prime Video 頁：和舊標頭的三條 @match 等價（primevideo.com、amazon.co.jp／amazon.com 路徑或查詢字串含 video）。
// 寧寬勿窄（判窄了字幕功能會在原本有的頁面消失）：video 不分大小寫、不看連接埠。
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

// 有界讀取：Content-Length 超過上限不讀；讀副本逐塊累計，超過就 cancel。clone() 在第一個 await 前呼叫，播放器讀原回應不受影響。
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
        // 不 await：clone() 是 tee，副本的 cancel 要等原分支（播放器那份）也結束才完成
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
  } catch (_) { /* 忽略 */ }
}

// 包裝 fetch：照常呼叫原本的 fetch、回傳同一個 Promise；旁邊的觀察者出錯不影響回傳值。
// 用方法簡寫建立：名稱是 fetch、沒有 prototype、length 為 1（和原生一樣）。onCall 的回傳值交給 inspect 的第三個參數。
function createFetchWrapper(origFetch, inspect, onCall) {
  const holder = {
    fetch(input) {
      let tag;
      try { if (typeof onCall === 'function') tag = onCall(input); } catch (_) { /* 忽略 */ }
      const p = origFetch.apply(this, arguments);
      try {
        if (p && typeof p.then === 'function') {
          p.then((res) => {
            try { inspect(res, input, tag); } catch (_) { /* 觀察失敗不影響播放器 */ }
          }, () => { /* 原請求失敗由呼叫端自己處理；這裡只避免多出未處理的拒絕 */ });
        }
      } catch (_) { /* 忽略 */ }
      return p;
    },
  };
  return holder.fetch;
}

// 解析腳本標頭（測試與之後的版本顯示用）：回 { key: [值…] }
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

// ---- 語言 ----

// 主語言小寫（jp → ja）；不合法回 ''
function normalizeLang(s) {
  if (typeof s !== 'string') return '';
  const primary = s.trim().split(/[-_]/)[0].toLowerCase();
  if (!/^[a-z]{1,8}$/.test(primary)) return '';
  return primary === 'jp' ? 'ja' : primary;
}

// 開關開、字幕語言與目標語言的主語言相同 → 不翻
function shouldSkipTranslation(subLang, targetLang, skipIfTargetLang) {
  if (!skipIfTargetLang) return false;
  const a = normalizeLang(subLang);
  if (!a) return false;
  return a === normalizeLang(targetLang);
}

// ---- TTML2 解析（不依賴 DOM）：線性的小型標籤掃描器 ----

const RUBY_DROP_ROLES = new Set(['text', 'textcontainer', 'delimiter']); // 注音本身與括號：連內容丟棄
const XML_MAX_DEPTH = 256;        // <p> 內巢狀元素上限（超過的元素不再往下推，內容歸給上一層）
const XML_CLOSE_SEARCH = 32;      // 結束標籤往上找配對的層數上限（避免惡意輸入變成平方時間）
const BR_NODE = Object.freeze({ br: true });

function isXmlSpace(c) { return c === 32 || c === 9 || c === 10 || c === 13; }

function localName(name) {
  const i = name.indexOf(':');
  return i === -1 ? name : name.slice(i + 1);
}

// 依「本地名稱」取屬性：先找完全相同的鍵，再找帶前綴的（xml:id、tts:ruby、ttp:frameRate…）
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

// 讀開始標籤（j 指向 '<' 後）：名稱不合法回 null；在標籤中途結束回 'eof'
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
      if (d === 60) return null; // 標籤裡（引號外）出現 '<'：不是標籤，開頭的 '<' 當文字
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

// 掃過整份文件呼叫 onOpen／onClose／onText；被截斷回 false。全程線性時間。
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

// 文字節點：XML 空白（含原始換行）壓成一個空格；非 CDATA 才解實體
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

// TTML 時間運算式 → 毫秒整數；解析不了回 NaN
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

// 樣式屬性解析（含樣式引用其他樣式；有環或過深就放棄）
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

// 元素的 ruby 角色：元素自己的 tts:ruby 優先；否則看 style 引用的樣式（後面的覆蓋前面的）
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

// <p> 的樹 → 文字（不遞迴，用明確的堆疊）；順便找第一個帶 region 的 span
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
  let tt = null;              // { attrs, timing }
  let rootChecked = false;
  let notTtml = false;
  const styles = new Map();   // 樣式 id → { ruby, writingMode, refs }
  const regions = new Map();  // 區域 id → { writingMode, refs }
  const scope = [];           // body／div 祖先：{ name, begin, region }
  let openRegion = null;      // 目前在哪個 <region> 裡（子 <style> 的 writingMode 歸給它）
  let cap = null;             // 擷取中的 <p>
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
      finishP(); // <p> 沒關就遇到外層結束：當作 <p> 已結束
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
  // 被截斷時，最後一句沒有結束標籤，內容可能不完整 → 丟棄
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
  cues.sort((x, y) => x.begin - y.begin); // Array#sort 是穩定排序
  return { lang: normalizeLang(attrOf(tt.attrs, 'lang') || ''), cues };
}

// 解析 TTML2 → { lang, cues:[{ id, begin, end, text, vertical }] }；任何輸入都不拋例外
function parseTtml(text) {
  if (typeof text !== 'string' || text === '') return { lang: '', cues: [] };
  try {
    return parseTtmlInner(text) || { lang: '', cues: [] };
  } catch (_) {
    return { lang: '', cues: [] };
  }
}

// ---- 人名對照表（腳本端）：抽出說話者、檢查伺服器回來的對照表 ----

const SPEAKER_MAX_CHARS = 40;          // 括號內（去頭尾空白後）最多幾個字元才算說話者
const SPEAKERS_MAX_ITEMS = 60;         // 一集最多送幾個說話者（超過時留出現次數多的）
const GLOSSARY_MAX_ENTRIES = 80;       // 以下三個與伺服器收 glossary 的限制相同（比它寬會讓之後每一段都被 400 拒絕）
const GLOSSARY_SOURCE_MAX_CHARS = 60;
const GLOSSARY_TARGET_MAX_CHARS = 80;
const GLOSSARY_TIMEOUT_MS = 30 * 1000; // 開播前等對照表的整體期限（從送出算起）；到期就不帶表開始翻
// 行首的成對括號：全形（…）或半形 (…)，括號內不可再有任何全形或半形括號
const SPEAKER_LABEL_RE = /^(?:（([^（）()]*)）|\(([^（）()]*)\))/;
const GLOSSARY_BRACKET_RE = /[（）()]/;
const LINE_BREAK_RE = /[\r\n\u2028\u2029]/;   // \u8207\u4f3a\u670d\u5668 subtitles.js \u7684 LINE_BREAK_RE \u76f8\u540c\uff08\u55ae\u884c\u5224\u5b9a\uff09

// 一句字幕裡的說話者：行首成對括號、後面還有台詞。整句只有括號（音效）不收。
// 已知誤收：音效獨佔第一行時會被當成說話者（對照表多一筆，無害）。
function speakersInText(text, out) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  for (let k = 0; k < lines.length; k++) {
    const m = SPEAKER_LABEL_RE.exec(lines[k]);
    if (!m) continue;
    const name = (m[1] !== undefined ? m[1] : m[2]).trim();
    // 伺服器只收單行名字：含 \r、U+2028、U+2029 會讓整張表 400，跳過
    if (!name || name.length > SPEAKER_MAX_CHARS || LINE_BREAK_RE.test(name)) continue;
    let speaking = lines[k].slice(m[0].length).trim() !== '';
    for (let j = k + 1; !speaking && j < lines.length; j++) speaking = lines[j] !== '';
    if (speaking) out.push(name);
  }
}

// 整集的說話者：去重、依首次出現；超過上限時依出現次數留前 60 個
function extractSpeakers(cues) {
  if (!Array.isArray(cues)) return [];
  const stats = new Map();     // 名字 → { count, first }（Map 保留插入順序＝首次出現順序）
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

// 伺服器回來的對照表：與送出的說話者一對一、每筆合乎伺服器限制才用；任何一筆不合法 → null（整份不用）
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

// 對照表內容的短雜湊（與順序無關；驗收時確認用的是哪一份）
function glossaryHash(entries) {
  const pairs = entries.map((e) => [e.source, e.target]);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return shortHash(JSON.stringify(pairs));
}

// ---- 分段、順序、錯誤分類（計畫 4.5）----

const CHUNK_MAX_CUES = 30;
const CHUNK_MAX_CHARS = 6000;
const CUE_MAX_CHARS = 2000;
const CONTEXT_MAX_CUES = 5;
const CONTEXT_MAX_CHARS = 1000;
// 首幾句搶先翻譯：目前段交件拿到號碼牌（沒命中快取）時，另送從播放位置起最多幾句的優先小段；小段自己的總期限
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

// 前文：最近最多 5 句；合計超過 1,000 字元就從最舊的丟
function buildContext(prevTexts) {
  const ctx = prevTexts.slice(-CONTEXT_MAX_CUES);
  let total = 0;
  for (const s of ctx) total += s.length;
  while (ctx.length && total > CONTEXT_MAX_CHARS) total -= ctx.shift().length;
  return ctx.map((text) => ({ text }));
}

// 固定切段（同樣輸入一定同樣輸出）：段內 ≤ 30 句、≤ 6,000 字元；單句 > 2,000 字元進 skipped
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

// 播放位置所在的段（第一個 end > t 的段）
function chunkIndexAt(chunks, tMs) {
  if (!Array.isArray(chunks) || chunks.length === 0) return -1;
  const t = Number(tMs);
  if (!Number.isFinite(t)) return 0;
  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i] && t < chunks[i].end) return i;
  }
  return chunks.length - 1;
}

// 首幾句小段：從段內第一句還沒播完（end > t）的句子起取最多 maxCues 句，前文照 chunkCues 的規則（前段留下的＋本段前面的句子）。
// 不改段本身也不改切段；整段本來就不超過上限、或段內句子都播完了 → null（不另送）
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
    // 沒有結束時間的句子當作還沒播完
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

// 送出順序：目前那段 → 往後到最後 → 回頭從第一段到目前之前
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
  // 伺服器的腳本相容下限（426）：這一頁不再送功能請求（makeParallelXhr），停下並提示重新整理／更新腳本
  SCRIPT_TOO_OLD: 'scriptOld',
  ISOLATION_CHECK_FAILED: 'isolation',
  SPAWN_ERROR: 'isolation',
  // Claude Code 沒登入／沒裝（伺服器只對認得它們的新版腳本回這兩個；網頁翻譯平常會先暫時改用 Google，只有改用也失敗才會收到）
  CLAUDE_NOT_LOGGED_IN: 'claudeLogin',
  CLAUDE_NOT_FOUND: 'claudeMissing',
  SHUTTING_DOWN: 'shutdown',
  // 該功能選了本機 PLaMo 3、但本機模型無法使用：停下並提示，不自動重試
  PLAMO_MISSING: 'plamo',
  PLAMO_LOAD_FAILED: 'plamo',
  PLAMO_CRASHED: 'plamo',
  // 網頁翻譯或影片字幕選了 Google 翻譯、但連不上或回應壞掉（伺服器已重試過 1 次）：停下並提示，不自動改用別的引擎
  GOOGLE_UNAVAILABLE: 'google',
  GOOGLE_BAD_RESPONSE: 'google',
});
// 反白、輸入框：這些錯誤碼顯示「本機模型無法使用」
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

// 回應的 fallback（Claude Code 無法使用、伺服器暫時改用的引擎）→ 'google'｜'plamo'；沒有或不認得回 ''
function fallbackEngineOf(v) {
  const f = isObj(v) ? v.fallback : null;
  return f === 'google' || f === 'plamo' ? f : '';
}

// fallback 引擎 → 「暫時用…」的提示鍵；沒有回 null
function fallbackNoteKey(engine) {
  if (engine === 'google') return 'fallbackGoogle';
  if (engine === 'plamo') return 'fallbackPlamo';
  return null;
}

// stop 類錯誤的原因：'auth'|'unreachable'|'isolation'|'claudeLogin'|'claudeMissing'|'shutdown'|'plamo'|'google'|'scriptOld'；不是 stop 類回 null
function stopReasonOf(err) {
  const { kind, status, code } = errorParts(err);
  if (kind === 'timeout' || kind === 'abort') return null;
  if (kind === 'network') return 'unreachable';
  if (status === 401 || status === 403) return 'auth';
  return Object.prototype.hasOwnProperty.call(STOP_REASON_BY_CODE, code) ? STOP_REASON_BY_CODE[code] : null;
}

// 先看 kind，再看錯誤代碼，最後才看 HTTP 狀態（同一個狀態碼對應多種代碼）。SCHEMA_MISMATCH／INVALID_MODEL_JSON
// 伺服器已重試過，腳本不再重試（否則一段最壞跑 4 次 claude）；只有伺服器的翻譯逾時可重試 1 次。
function classifyError(err) {
  const { kind, status, code } = errorParts(err);
  if (kind === 'timeout' || kind === 'abort') return 'fail';
  if (stopReasonOf(err)) return 'stop';
  if (code === 'QUEUE_FULL' || code === 'GOOGLE_RATE_LIMITED') return 'backoff';   // Google 限流：同樣等一會兒再送
  if (status === 504 || code === 'TIMEOUT') return 'retry';
  return 'fail';
}

// QUEUE_FULL 第 attempt 次（1 起）的等待毫秒；第 7 次起回 null（放棄）
function backoffDelay(attempt, random) {
  const a = Math.floor(Number(attempt));
  if (!(a >= 1) || a > BACKOFF_BASE_MS.length) return null;
  let r = typeof random === 'function' ? Number(random()) : 0;
  if (!Number.isFinite(r)) r = 0;
  r = Math.min(Math.max(r, 0), 1);
  return Math.round(BACKOFF_BASE_MS[a - 1] * (1 + BACKOFF_JITTER * r));
}

// 伺服器回的譯文要與送出的逐句對應（數量、順序、id）；不符回 null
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

// 排程器：傳輸與計時器由外部注入；chunkIndex 是 start() 收到的陣列位置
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
  let info = [];   // 每段：{ status:'pending'|'inflight'|'waiting'|'done'|'failed', retryUsed, backoffs, req, wait }
  let queue = [];
  let current = 0;
  let inFlight = 0;
  let sendSeq = 0;
  let urgentIndex = -1;   // seek() 的目標段：只有它送出時帶 { urgent: true }（seek 結束就清掉，不殘留）

  function report(e) {
    if (typeof d.onError !== 'function') return;
    try { d.onError(e); } catch (_) { /* 忽略 */ }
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

  // 清計時器、abort 在飛的請求，退回 pending。呼叫前世代要先加一。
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
    if (myGen !== gen) return; // send 裡面呼叫了 stop／start
    if (!handle || !handle.promise || typeof handle.promise.then !== 'function') {
      x.status = 'failed';
      call(d.onChunk, i, { ok: false, reason: 'send-error' });
      return;
    }
    // seq：交給傳輸層的先後（seek 用）；promote：把在飛的目標段升為優先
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
      queue.unshift(i); // 回到佇列最前面，照樣經過 pump（不突破在飛上限）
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
    if (myGen !== gen || halted) return; // 舊世代或已停止：丟棄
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
    if (myGen !== gen || halted) return; // 回呼裡停止了，或 stop 類錯誤（halt 已發過狀態）
    pump();
    emit();
  }

  function newInfo() {
    return { status: 'pending', retryUsed: false, backoffs: 0, req: null, wait: null };
  }

  // opts.done：已經有譯文、不用再送的段（陣列或 Set）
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

  // 跳轉：依新位置重排，取消擋在目前段前面的在飛請求（退回 pending，不算失敗）
  function seek(currentChunk) {
    if (!started || halted || chunks.length === 0) return;
    const myGen = gen;
    current = clampIndex(currentChunk, chunks.length);
    const target = info[current];
    const st = target && target.status;
    if (st === 'pending' || st === 'inflight') {
      const before = st === 'inflight' && target.req ? target.req.seq : Infinity;
      // 先全部解除綁定再 abort：abort 可能同步觸發回呼或重入（stop／start／seek）
      const olds = [];
      info.forEach((x, i) => {
        if (i === current || x.status !== 'inflight') return;
        if (x.req && !(x.req.seq < before)) return;   // 比目標段晚交出去的：保留
        if (x.req) olds.push(x.req);
        x.req = null;
        x.status = 'pending';
        inFlight--;
      });
      // 中途重入也要全部 abort 完（已解除綁定的 cancelAll 看不到）
      for (const r of olds) {
        try { if (typeof r.abort === 'function') r.abort(); } catch (e) { report(e); }
      }
      if (myGen !== gen || halted) return;
      // 目標段已在飛：請傳輸層把它升為優先（號碼牌模式才有 promote）
      const tr = st === 'inflight' ? target.req : null;
      if (tr && typeof tr.promote === 'function') {
        try { tr.promote(); } catch (e) { report(e); }
        if (myGen !== gen || halted) return;
      }
    }
    urgentIndex = current;
    requeue();
    pump();
    urgentIndex = -1;   // 目標段這次沒送出（done／waiting／failed）→ 不留到之後
  }

  // 失敗的段重新排入（停止狀態下＝恢復）；currentChunk：先依它重排（斷線恢復時用）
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

// ---- 號碼牌傳輸層（計畫 imt-lite-ticket 第 4 節）：瀏覽器對本機一次只放行一筆，所以自己排隊；
// 交件優先，手上有號碼牌時每 2 筆交件插一筆取件。伺服器回 404 → { kind: 'unsupported' } ----

const TICKET_SUBMIT_PATH = '/translate/subtitles/submit';
const TICKET_POLL_PATH = '/translate/subtitles/poll';
const TICKET_SUBMIT_TIMEOUT_MS = 10 * 1000;
const TICKET_POLL_EXTRA_MS = 8 * 1000;          // 取件逾時＝waitMs＋這個
const TICKET_POLL_WAIT_MS = 1000;               // 交件回應沒給 pollWaitMs 時用
const TICKET_POLL_WAIT_MIN_MS = 200;
const TICKET_POLL_WAIT_MAX_MS = 3000;           // 與伺服器 waitMs 的上限相同
const TICKET_LIST_MAX = 16;                     // tickets／drop／urgent 每筆各最多幾個（與伺服器相同）
const TICKET_SUBMITS_PER_POLL = 2;              // 手上有號碼牌時，連續幾筆交件後必須插一筆取件
const TICKET_POLL_TIMEOUTS_MAX = 2;             // 取件連續逾時幾次就當成連不上
const TICKET_ID_RE = /^[0-9a-f]{24}$/;

function clampPollWait(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return TICKET_POLL_WAIT_MS;
  return Math.round(Math.min(Math.max(v, TICKET_POLL_WAIT_MIN_MS), TICKET_POLL_WAIT_MAX_MS));
}

// 路徑參數：要是 / 開頭、不含空白的字串，否則用預設值
function ticketPathOr(v, def) {
  return typeof v === 'string' && /^\/[^\s?#]*$/.test(v) ? v : def;
}

// 重新交件時嘗試編號的偏移（伺服器的嘗試編號每張號碼牌從 1 數、實際最多 2）
const TICKET_ATTEMPT_STRIDE = 1000;

// 取件回應裡的進度：{ attempt: 1 以上整數, version: 1 以上整數, items: [{ id, text }] }
function isValidPartial(p) {
  return isObj(p) && Number.isInteger(p.attempt) && p.attempt >= 1 && Number.isInteger(p.version) && p.version >= 1 &&
    Array.isArray(p.items) && p.items.every((it) => isObj(it) && typeof it.id === 'string' && typeof it.text === 'string');
}

// request(path, body, timeoutMs, cb) 回可 abort() 的控制柄。對外：send(body, { urgent, deadlineMs, onProgress, onPending }) → { promise, abort, promote }。
// onProgress（選填，網頁翻譯「翻好一段先顯示」）：取件時帶 seen，還在等的號碼牌有更新的進度就呼叫 onProgress({ attempt, version, items })；
// 沒有任何一筆帶 onProgress 時取件內容和以前逐字相同
// onPending（選填，影片字幕「首幾句搶先翻譯」）：交件第一次收到 202 拿到號碼牌時同步呼叫一次（命中快取、錯誤、已放棄都不呼叫）
// 選填：submitPath／pollPath／resultField（不傳＝字幕）、validResult（預設 Array.isArray）、
// flushDrops（圖片：沒號碼牌可取件時也送出待丟的、reset 不清掉）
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
  // from：那一筆回應（交件當場結束＝整個回應、取件＝那一張號碼牌的結果）；帶 noInline:true（網頁翻譯：不收行內重排）才多這個鍵；
  // 帶 fallback（Claude Code 無法使用、伺服器暫時改用的引擎）才多 fallback；帶認得的 engine（這次實際用的引擎）才多 engine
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
  const active = new Set();   // 還沒有結果的 send（Set 保留建立順序）
  let queue = [];             // 待交件（urgent 在前）
  const held = new Map();     // 號碼牌 → send
  let dropList = [];          // 要請伺服器丟掉的號碼牌（送達才移除）
  let urgentList = [];        // 要請伺服器升級的號碼牌（只隨取件帶出；送達才移除）
  let busy = null;            // 在飛的那一筆 { gen, done, handle }
  let submitsSincePoll = 0;
  let pollTimeouts = 0;

  function diag(data) {
    if (typeof d.onDiag !== 'function') return;
    try { d.onDiag('ticket', data); } catch (_) { /* 診斷失敗不影響傳輸 */ }
  }

  function addUnique(list, id) { if (list.indexOf(id) === -1) list.push(id); }
  function without(list, ids) { return list.filter((x) => ids.indexOf(x) === -1); }

  // urgent 排在所有一般交件前面；front＝排在同一類的最前面（unknown 重新交件用）
  function enqueue(job, front) {
    const firstNormal = queue.findIndex((j) => !j.urgent);
    const normalAt = firstNormal === -1 ? queue.length : firstNormal;
    let k;
    if (job.urgent) k = front ? 0 : normalAt;
    else k = front ? normalAt : queue.length;
    queue.splice(k, 0, job);
  }

  // 結束一筆（只結束一次）：清總期限計時器、從待發與手上的號碼牌移除
  function finish(job, ok, value) {
    if (job.settled) return;
    job.settled = true;
    active.delete(job);
    if (job.timer !== null) {
      const t = job.timer;
      job.timer = null;
      try { clearTimer(t); } catch (_) { /* 忽略 */ }
    }
    const qi = queue.indexOf(job);
    if (qi !== -1) queue.splice(qi, 1);
    if (job.ticket !== null && held.get(job.ticket) === job) held.delete(job.ticket);
    if (ok) job.resolve(value);
    else job.reject(value);
  }

  // 放棄（abort）或總期限到：已有號碼牌 → 進 drop；交件在飛 → 晚到的 202 會進 drop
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

  // 和同步送法相同形狀的錯誤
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
    for (const job of [...active]) finish(job, false, { kind: 'unsupported' });   // 照 send 的先後
  }

  function dispatch(op, path, body, timeoutMs, onReply) {
    const t0 = now();
    const req = { gen, done: false, handle: null };
    busy = req;
    const cb = (raw) => {
      if (req.done) return;
      req.done = true;
      if (req.gen !== gen) return;   // reset 之前的請求：丟棄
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
        if (job.settled) { addUnique(dropList, json.ticket); return; }   // 交件在飛時被放棄
        job.state = 'held';
        job.ticket = json.ticket;
        held.set(json.ticket, job);
        if (job.promoteLate) addUnique(urgentList, json.ticket);
        // 選填 onPending：這筆第一次拿到號碼牌（沒命中快取）的當下通知一次；重新交件再拿到不重複通知
        if (job.onPending && !job.pendingNotified) {
          job.pendingNotified = true;
          try { job.onPending(); } catch (_) { /* 不影響傳輸 */ }
        }
        return;
      }
      if (json && r.status === 200 && json.status === 'done' && validResult(json[resultField])) {
        supportedState = true;
        finish(job, true, resultOf(json[resultField], r.xCache === 'HIT', json));
        return;
      }
      finish(job, false, errorOf(r));   // 已放棄的不會再 reject 一次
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
        if (r.failure === 'timeout' && ++pollTimeouts < TICKET_POLL_TIMEOUTS_MAX) return;   // pump 會再取件
        pollTimeouts = 0;
        failHeld({ kind: 'network' });
        return;
      }
      if (r.status === 404) { markUnsupported(); return; }
      pollTimeouts = 0;
      const results = r.status === 200 && isObj(r.json) && Array.isArray(r.json.results) ? r.json.results : null;
      if (!results) { failHeld(errorOf(r)); return; }   // 401／403／其他非 200／內容不對：全部結束（不空轉）
      supportedState = true;
      dropList = without(dropList, drop);
      urgentList = without(urgentList, urgent);
      for (const x of results) {
        if (!isObj(x) || typeof x.ticket !== 'string') continue;
        const job = held.get(x.ticket);
        if (!job) continue;   // 已放棄或已結束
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
            job.reissued = true;   // 每筆 send 只重新交件一次
            job.ticket = null;
            job.seenV = 0;         // 新號碼牌的進度版本從頭算
            if (job.onProgress) {
              // 換了號碼牌＝換了嘗試：交一份新嘗試、沒有段落的進度（顯示端留著舊的，新號碼牌寫到同一段才換）
              job.attemptBase += TICKET_ATTEMPT_STRIDE;
              try { job.onProgress({ attempt: job.attemptBase, version: 0, items: [] }); } catch (_) { /* 顯示失敗不影響傳輸 */ }
            }
            job.state = 'queued';
            enqueue(job, true);
          }
        }
        else if (x.status === 'pending' && job.onProgress && isValidPartial(x.partial) && x.partial.version > job.seenV) {
          job.seenV = x.partial.version;
          // 嘗試編號加上這筆 send 第幾張號碼牌的偏移：重新交件後新號碼牌的嘗試從 1 數，也不會和舊號碼牌的混在一起
          const p = { attempt: job.attemptBase + x.partial.attempt, version: x.partial.version, items: x.partial.items };
          try { job.onProgress(p); } catch (_) { /* 顯示失敗不影響傳輸 */ }
        }
        // pending：繼續等
      }
    });
  }

  // 沒有在飛的請求才發下一筆：交件優先，有號碼牌才取件
  function pump() {
    if (busy) return;
    const haveTickets = held.size > 0;
    if (queue.length && !(haveTickets && submitsSincePoll >= TICKET_SUBMITS_PER_POLL)) {
      sendSubmit(queue.shift());
      return;
    }
    if (haveTickets) sendPoll(queue.length ? 0 : pollWaitMs);
    else if (flushDrops && dropList.length) {
      // 取件至少要一張號碼牌：問的就是要丟的（先丟再問）；只送一次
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
        try { clearTimer(t); } catch (_) { /* 忽略 */ }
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
      try { b.handle.abort(); } catch (_) { /* 忽略 */ }
    }
    if (flushDrops) pump();
  }

  return { send, supported: () => supportedState, reset };
}

// ---- 找句子、畫面鍵、字幕軌識別、作品名（計畫 4.6、4.10）----

// 索引：依 begin 排序（同 begin 保持輸入順序）＋ maxEnd 前綴最大值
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

// 目前該顯示的句子（begin ≤ t < end），依輸入順序回傳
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

// 畫面鍵：句子 id＋每句有沒有譯文＋設定版本；鍵變了才重畫
function renderKey(active, translations, settingsVersion) {
  const list = Array.isArray(active) ? active : [];
  return JSON.stringify([
    settingsVersion === undefined ? null : settingsVersion,
    list.map((c) => [c && c.id, hasTranslation(translations, c && c.id) ? 1 : 0]),
  ]);
}

// 字幕軌識別：網址去掉查詢字串與 # ＋ 內容長度 ＋ 內容雜湊
function trackKey(url, text) {
  const s = typeof text === 'string' ? text : (text == null ? '' : String(text));
  let base = '';
  try { base = stripQuery(url == null ? '' : String(url)); } catch (_) { base = ''; }
  return `${base}|${s.length}|${shortHash(s)}`;
}

// 作品名：先 h1 再播放器標題；壓空白、最長 200 字元（不切斷代理對）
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

// 播放器字幕開關（計畫 4.10）：看得到原生字幕 → on；在播、有台詞超過 1 秒卻看不到或暫停中判定 → off
function nativeCaptionsNext(prev, obs) {
  const o = obs && typeof obs === 'object' ? obs : {};
  if (o.nativePresent) return 'on';
  if (o.pausedOff) return 'off';
  if (o.playing && typeof o.cueActiveMs === 'number' && o.cueActiveMs > NATIVE_OFF_AFTER_MS) return 'off';
  return prev === 'off' ? 'off' : 'on';
}

// 「有台詞卻沒有原生字幕節點」的累計與暫停中的判定（計畫 4.10），全用影片時間。看到節點才歸零、空檔凍結；
// 跳轉前留下的節點不記（播放器換句時會短暫沒有節點）。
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
// 有廣告的片：播放時間含廣告、字幕檔只有正片時間。拿播放器自己的原生字幕（藏著仍在 DOM）出現的那一刻比對字幕檔，
// 偏移＝播放時間 − 該句開始。真機：原生字幕比台詞晚 0.2–0.95 秒才出現（不會早），所以取一群樣本的最小值。
const ALIGN_CONFIRM_N = 3;            // 新的偏移：順序一致的連續 3 句同意才採用（修訂 2）
const ALIGN_AGREE_MS = 1200;          // 同一個偏移的樣本彼此差多少以內算一致
const ALIGN_BIG_MS = 1000;            // 和目前偏移差超過 1 秒才算新的偏移（步驟 1）
const ALIGN_REFINE_MS = 250;          // 和目前一致的樣本，下緣差這麼多才微調
const ALIGN_WINDOW = 8;               // 微調看最近幾句
const ALIGN_MAX_CANDIDATES = 64;      // 重複台詞最多留幾個候選
const ALIGN_MAX_ABS_MS = 4 * 3600 * 1000;
const ALIGN_PENDING_MS = 20000;       // 廣告結束後最多等多久重新確認（期間不判原生字幕關閉）
const AD_PROVISIONAL_MAX_MS = 10 * 60 * 1000;   // 片中廣告最長算多久（含連播）；超過就不拿廣告長度當暫定偏移
const MANUAL_STEP_MS = 500;           // 微調鍵每按一次
const MANUAL_MAX_MS = 10000;          // ±10 秒（和設定頁 offsetMs 範圍相同）
const OFFSET_STORE_KEY = 'subOffsets';   // GM 儲存：{ "作品ID|字幕軌雜湊": { ms, at } }
const OFFSET_STORE_MAX = 200;
const SKIP_NOTICE_MS = 5000;          // 「字幕已是…」顯示多久
const ENGINE_HINT_MS = 5000;          // 「字幕：Google 翻譯」這類引擎提示顯示多久（Prime Video、直播字幕共用；從真的出現在畫面上起算）
const OFFSET_HINT_MS = 2000;          // 「字幕提早 0.5 秒」提示顯示多久

function normCaptionText(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, '') : '';
}

// 字幕檔文字（去空白）→ 在索引裡的位置（index.cues 依開始時間排序）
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

// 一句新出現的原生字幕 → 候選 [{ idx, off }]；重複台詞每個位置都是候選（太多時留離 expectOff 近的）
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

// 最近 3 筆樣本（舊→新）裡有沒有一組句子位置遞增、偏移彼此差 ≤ ALIGN_AGREE_MS 的；有 → { off：三筆最小值, spread }
// 重複的一串台詞（副歌、同樣三句在兩處）會有好幾組都成立、偏移卻差很多：有一組和目前偏移 cur 一致就回那一組（不換）；
// 都不一致就回 null（分不出是哪一處，等之後的樣本）。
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

// 收一筆樣本（cands）後的狀態。大變化（> 1 秒）要 3 句確認；和目前一致的樣本只往下微調
// （原生字幕只會晚出現，樣本下緣比目前低才代表目前偏移取得太大；重複台詞的樣本不拿來微調）。
// 回 { samples, autoMs, changed, confirmed（目前偏移已被樣本確認）, why }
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
// 播放時間把廣告算進去（片中、片頭都是；真機：片頭廣告後正片從廣告長度那裡開始），所以：
// - 基準 confirmed／provisional：舊偏移＋廣告長；'none'（這支影片還沒有任何偏移，例如片頭廣告）：從 0 起算＝廣告長。
// - 'untrusted' 或其他：no-baseline（不串接）。跳轉過、長度不合理、結果超出範圍 → 不採用。
// 呼叫端只在基準是 confirmed／provisional 而不採用時藏譯文；base 'none' 不採用時照舊行為。
// o：{ startMs, endMs（廣告開始／結束時的播放時間）, baseAuto, baseState, seeked }
// 回 { ok, autoMs（ok 時）, durMs（算不出是 null）, base：'confirmed'｜'provisional'｜'none'｜null（沒有基準）,
//      reason：applied｜no-baseline｜seeked｜bad-duration｜out-of-range }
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

// 片中廣告期間跳轉過（adProvisionalOffset 回 seeked）時的偏移窗口（plans/yakuru-prime-ad-anchor.md）：
// 廣告前後的播放時間差 durMs＝廣告長＋這段期間的跳轉，只要沒退回廣告開始點之前，正確偏移就在 [舊偏移, 舊偏移＋durMs]；兩端放寬樣本一致容差。
// baseAuto：廣告開始時已確認／暫定的偏移。沒有基準、長度不合理 → null
function adAnchorWindow(baseAuto, durMs) {
  if (typeof baseAuto !== 'number' || !Number.isFinite(baseAuto)) return null;
  if (typeof durMs !== 'number' || !Number.isFinite(durMs) || durMs <= 0 || durMs > AD_PROVISIONAL_MAX_MS) return null;
  return { base: baseAuto, lo: baseAuto - ALIGN_AGREE_MS, hi: baseAuto + durMs + ALIGN_AGREE_MS };
}

// 一句原生字幕的候選 cands（alignCandidates）能不能拿來暫定：這句在整份字幕檔的每一處都落在窗口內、且彼此差 ≤ ALIGN_AGREE_MS
// 才回最小值（和 alignConfirm 取下緣一致）；有一處在窗口外（重複台詞、Prime 往回跳時對的那處在外面）、窗口內分不出、沒有候選 → null。
// total：這句在字幕檔裡一共幾處（給了而和 cands 數量不同＝有候選被截掉或丟掉，看不到全部 → null）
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

// 作品 ID：網址的 /detail/<ID> 或 /dp/<ID>（含 /gp/video/detail/）；認不出回 ''（只存在這次）
function workIdOf(pathname) {
  const m = /\/(?:detail|dp)\/([A-Za-z0-9]{8,64})(?:[/?#]|$)/.exec(typeof pathname === 'string' ? pathname : '');
  return m ? m[1] : '';
}

// 逐作品微調的儲存鍵：作品 ID ＋ 字幕檔網址路徑的雜湊（不含主機、查詢字串與簽名）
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

// 寫一筆並回新的 JSON；超過上限丟最舊的（at 最小）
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

// dir：-1＝提早、+1＝延後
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

// 鍵盤事件 → 'earlier'（Alt＋逗號）｜'later'（Alt＋句點）｜null。用實體鍵（e.code）認，Shift 有沒有按都算。
// 可編輯元素、輸入法選字、沒按 Alt、帶 Ctrl／Meta（AltGr 是 Ctrl＋Alt）都略過；單按 < > 不歸我們，留給播放器調播放速度
function offsetKeyAction(e, editable) {
  if (!e || typeof e !== 'object' || editable) return null;
  if (e.isComposing || e.keyCode === 229) return null;
  if (e.altKey !== true || e.ctrlKey || e.metaKey) return null;
  if (e.code === 'Comma') return 'earlier';
  if (e.code === 'Period') return 'later';
  return null;
}

// 狀態標籤：固定優先順序，第一個成立的就是；null＝收起（修訂 7、8）。
// 「翻譯中 n/m」＝這次播放還沒跳轉過；跳轉到還沒翻好的段之後＝「這段翻譯中…」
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
  // 目前段翻好、不在對齊中：這條字幕軌的引擎提示（只顯示一陣子，見 updateStatus）排在最後，其他狀態都優先
  if (p.currentReady) return p.aligning ? { key: 'aligning' } : p.engineHint ? { key: 'engHintSubs' } : null;
  if (p.schedState === 'translating') {
    return p.seeked ? { key: 'translatingHere' } : { key: 'translating', params: { done: p.done, total: p.total } };
  }
  if (p.schedState === 'partial') return { key: 'partialFailed' };
  return { key: 'preparing' };
}

// 目標語言 → 語言名稱的提示鍵（「字幕已是中文」）
function langNameKey(lang) {
  const base = typeof lang === 'string' ? lang.toLowerCase().split('-')[0] : '';
  return { zh: 'langZh', en: 'langEn', ja: 'langJa', ko: 'langKo' }[base] || '';
}

// ---- 生命週期：guard／teardown（計畫 4.10）----

// guard 包的函式丟例外 → 記錄＋teardown('error')，不往外丟；teardown 只執行第一次
function createLifecycle(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  let dead = false;
  function log(label, err) {
    if (typeof o.log !== 'function') return;
    try { o.log(label, err); } catch (_) { /* 忽略 */ }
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

// ---- 提示文字（計畫 4.7）----

const MESSAGES = Object.freeze({
  'zh-TW': Object.freeze({
    needSubtitles: '請打開播放器的字幕',
    serverDown: '連不上翻譯伺服器，請確認它已經開啟。如果已經移除 Yakuru，請到 Tampermonkey 刪除這個腳本。',
    badToken: '通行碼不對，請開一次設定頁重新配對',
    notPaired: '還沒配對，請開一次設定頁',
    isolationFailed: '伺服器的 Claude 檢查沒過，請看設定頁',
    plamoUnavailable: '本機翻譯模型無法使用，請到設定頁「模型」分頁查看，或改回 Claude',
    googleUnavailable: 'Google 翻譯目前無法使用，可到設定頁「模型」分頁換回 Claude',
    googleRateLimited: 'Google 翻譯暫時限制了請求次數，請稍後再試',
    claudeNotLoggedIn: 'Claude Code 還沒登入：請在終端機執行 claude，照提示登入（登入後會自動恢復）',
    claudeMissing: '找不到 Claude Code，請看設定頁的安裝說明',
    fallbackGoogle: 'Claude Code 目前無法使用，暫時用 Google 翻譯',
    fallbackPlamo: 'Claude Code 目前無法使用，暫時用本機模型翻譯',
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
    // Prime Video 狀態標籤與字幕時間微調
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
    // 網頁文字翻譯（懸浮球提示與選單）
    webTranslating: '翻譯中…',
    webTranslated: '已翻譯',
    webShowOriginal: '顯示原文',
    serverOutdated: '本機伺服器需要更新（請重新啟動伺服器）',
    // 伺服器回 426 SCRIPT_TOO_OLD（這一版腳本低於伺服器的相容下限）：這一頁不再送功能請求
    scriptTooOld: '腳本太舊，請重新整理這一頁；還是一樣就到設定頁更新腳本',
    webBudgetPaused: '這一頁已翻很多內容，再點一下繼續',
    webFramePartial: '部分內嵌區塊沒翻完',
    menuTranslatePage: '翻譯這一頁',
    menuShowOriginal: '顯示原文',
    // 懸浮球小面板（用字照設定頁）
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
    webAutoAll: '所有網站都會自動翻譯，請到設定頁調整',
    webAutoParent: '這個網站由上層網域的規則涵蓋，請到設定頁調整',
    webAutoBlocked: '這個網站在「停用的網站」裡，自動翻譯不會生效',
    webAutoNoHost: '這個網址不是一般的網域名稱，無法加入',
    webSaveFailed: '沒有存成功，請稍後再試',
    // 反白翻譯（選取處旁的小圖示與浮層）
    selTranslate: '翻譯選取的文字',
    selLoading: '翻譯中…',
    selCopy: '複製譯文',
    selCopied: '已複製',
    selCopyFailed: '無法複製',
    selBusy: '翻譯伺服器忙碌中，請稍後再試',
    selTimeout: '翻譯逾時，請稍後再試',
    selFailed: '翻譯失敗，請稍後再試',
    // 輸入框翻譯（輸入框旁的小提示）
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
    // 寫作輔助（快速鍵叫出的面板）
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
    wrtGoogleOnlyTranslate: '寫作輔助選了 Google 翻譯：只能用「翻譯」，潤飾與照要點寫需要 Claude；參考內容不會送出。',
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
    // 圖片翻譯（圖片角落的按鈕與提示）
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
    imgBlocked: '這個網站不允許顯示譯圖',
    imgRenderOff: '無法產生譯圖：伺服器那台電腦需要 Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv，含 opencv 與 pillow）',
    imgRenderFail: '產生譯圖失敗',
    // 翻譯畫面這一頁（Alt+P、選單、懸浮球面板）
    imgPageUnreadable: '這個網站把畫面保護起來，讀不到內容',
    imgPageNone: '畫面上沒有找到可以翻的圖',
    // 讀不到畫面的閱讀器改請瀏覽器分享這個分頁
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
    isolationFailed: "The server's Claude check failed. See the settings page.",
    plamoUnavailable: 'The local translation model is unavailable. Check the Models page in settings, or switch back to Claude.',
    googleUnavailable: 'Google Translate is unavailable right now. You can switch back to Claude on the Models page in settings.',
    googleRateLimited: 'Google Translate is limiting requests for now. Please try again later.',
    claudeNotLoggedIn: 'Claude Code is not signed in. Run claude in a terminal and follow the prompts to sign in (translation resumes automatically afterwards).',
    claudeMissing: 'Claude Code was not found. See the setup instructions on the settings page.',
    fallbackGoogle: 'Claude Code is unavailable right now; using Google Translate for the time being.',
    fallbackPlamo: 'Claude Code is unavailable right now; using the local model for the time being.',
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
    webTranslated: 'Translated',
    webShowOriginal: 'Show original',
    serverOutdated: 'The local server needs an update (restart the server)',
    scriptTooOld: "This userscript is too old. Reload this page; if that doesn't help, update the userscript from the settings page",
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
    webAutoAll: 'All sites are translated automatically. Change this on the settings page.',
    webAutoParent: 'A parent domain rule covers this site. Change it on the settings page.',
    webAutoBlocked: 'This site is in Disabled sites, so automatic translation won\'t run.',
    webAutoNoHost: "This address isn't a regular domain name, so it can't be added.",
    webSaveFailed: "Couldn't save. Try again in a moment.",
    selTranslate: 'Translate selection',
    selLoading: 'Translating…',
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
    wrtGoogleOnlyTranslate: 'Writing assistant is set to Google Translate: only "Translate" works. "Polish" and "Write / reply from notes" need Claude. Reference text isn\'t sent.',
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
    imgBlocked: "This site doesn't allow showing the translated image",
    imgRenderOff: "Can't make translated images: the server's computer needs the Python environment (%LOCALAPPDATA%\\Yakuru\\whisper-venv, with opencv and pillow)",
    imgRenderFail: "Couldn't make the translated image",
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
    isolationFailed: 'サーバーの Claude チェックに合格しませんでした。設定ページを確認してください',
    plamoUnavailable: 'ローカル翻訳モデルを使えません。設定ページの「モデル」タブを確認するか、Claude に戻してください',
    googleUnavailable: 'Google 翻訳を現在使えません。設定ページの「モデル」タブで Claude に戻せます',
    googleRateLimited: 'Google 翻訳のリクエスト回数が一時的に制限されています。しばらくしてからもう一度お試しください',
    claudeNotLoggedIn: 'Claude Code にログインしていません。ターミナルで claude を実行し、表示に従ってログインしてください（ログイン後は自動で再開します）',
    claudeMissing: 'Claude Code が見つかりません。設定ページのインストール手順を確認してください',
    fallbackGoogle: 'Claude Code を現在使えないため、一時的に Google 翻訳を使っています',
    fallbackPlamo: 'Claude Code を現在使えないため、一時的にローカルモデルを使っています',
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
    webTranslated: '翻訳済み',
    webShowOriginal: '原文を表示',
    serverOutdated: 'ローカルサーバーの更新が必要です（サーバーを再起動してください）',
    scriptTooOld: 'スクリプトが古すぎます。このページを再読み込みしてください。直らない場合は設定ページでスクリプトを更新してください',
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
    webAutoAll: 'すべてのサイトが自動翻訳されます。設定ページで変更してください',
    webAutoParent: 'このサイトは上位ドメインのルールに含まれています。設定ページで変更してください',
    webAutoBlocked: 'このサイトは「無効にするサイト」に入っているため、自動翻訳は動きません',
    webAutoNoHost: 'このアドレスは通常のドメイン名ではないため追加できません',
    webSaveFailed: '保存できませんでした。しばらくしてからもう一度お試しください',
    selTranslate: '選択したテキストを翻訳',
    selLoading: '翻訳中…',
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
    wrtGoogleOnlyTranslate: '文章作成アシストは Google 翻訳を選んでいます：「翻訳」だけ使えます。「推敲する」と「要点から作成／返信」には Claude が必要です。参考内容は送られません。',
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
    imgBlocked: 'このサイトでは翻訳した画像を表示できません',
    imgRenderOff: '翻訳画像を作れません：サーバーのパソコンに Python 環境（%LOCALAPPDATA%\\Yakuru\\whisper-venv、opencv と pillow 入り）が必要です',
    imgRenderFail: '翻訳画像を作れませんでした',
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

// 取提示文字：缺鍵退回繁中、再退回鍵名；{name} 換成 params.name
function t(key, lang, params) {
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const dict = own(MESSAGES, lang) ? MESSAGES[lang] : null;
  let s;
  if (own(dict, key)) s = dict[key];
  else if (own(MESSAGES[DEFAULT_UI_LANG], key)) s = MESSAGES[DEFAULT_UI_LANG][key];
  else return String(key);
  return s.replace(/\{([A-Za-z0-9_]+)\}/g, (all, name) => (own(params, name) ? String(params[name]) : all));
}

// 介面語言：設定是合法值就用；否則看瀏覽器語言（ja* → ja、en* → en、其餘繁中）
function pickUiLang(uiLang, navigatorLanguage) {
  if (typeof uiLang === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, uiLang)) return uiLang;
  const nav = typeof navigatorLanguage === 'string' ? navigatorLanguage.trim().toLowerCase() : '';
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('en')) return 'en';
  return DEFAULT_UI_LANG;
}

// ---- 給瀏覽器段用的判斷（純函式；計畫 4.3–4.10）----

const BASE_FONT_RATIO = 0.026;          // 字級 100% ＝ 畫面寬 × 2.6%（與設定頁預覽相同）
const LINE_GAP_PX = 4;                  // 兩行之間（與預覽相同）
const CONTROLS_GAP_PX = 24;             // 控制列顯示時，字幕區塊下緣距進度條把手上緣
const CONTROLS_FALLBACK_RATIO = 0.3;    // 找不到把手時抬到畫面高 30%
const STACK_MAX_RATIO = 0.8;            // 下緣距離最多到畫面高 80%（避免整塊被推出畫面）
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

// object-fit:contain 時畫面所在範圍（影片尺寸未知時回整個元素）
function pictureRect(elW, elH, videoW, videoH) {
  const w = Math.max(0, finiteOr(elW, 0));
  const h = Math.max(0, finiteOr(elH, 0));
  const vw = finiteOr(videoW, 0);
  const vh = finiteOr(videoH, 0);
  if (!(vw > 0 && vh > 0 && w > 0 && h > 0)) return { left: 0, top: 0, width: w, height: h };
  // 寬受限時寬度就是元素寬（不經過比例相乘，避免浮點誤差）；高受限同理
  const widthLimited = w * vh <= h * vw;
  const width = widthLimited ? w : (vw * h) / vh;
  const height = widthLimited ? (vh * w) / vw : h;
  return { left: (w - width) / 2, top: (h - height) / 2, width, height };
}

// 字幕層在容器裡的位置（containerBox 已扣掉邊框）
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

// 控制列顯示時字幕下緣至少要抬到多高（距畫面底的像素）：進度條把手上緣＋24px，沒有把手抬 30%，最多 80%；控制列沒顯示回 0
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

// 字幕下緣距畫面底的像素：控制列顯示時與「抬到進度條上方」取較大者（沒有把手時抬 30%）
function stackBottomPx(o) {
  const p = isObj(o) ? o : {};
  const ph = Math.max(0, finiteOr(p.pictureH, 0));
  const pct = Math.min(Math.max(finiteOr(p.bottomPercent, 10), 0), 100);
  const base = (ph * pct) / 100;
  if (!p.controlsVisible) return base;
  return Math.max(base, controlsLiftPx(p));
}

// ---- 字幕位置可拖曳（plans/imt-lite-subtitle-drag.md；修訂 1 的 R3：比例一律相對「可停留範圍」）----
// 座標都以字幕層為準：cx＝字幕區塊水平中心距字幕層左緣、bottom＝字幕區塊底邊距字幕層底緣（像素）。
// 可停留範圍 area 也用字幕層座標表示（直播＝字幕層本身；Prime Video＝播放器容器，含黑邊，可以比字幕層大）。
const SUB_POS_STORE_KEY = 'subPos';     // GM 儲存：{"v":1,"sites":{"live|主機":{"x":0.5,"b":0.31,"at":毫秒}}}
const SUB_POS_SCHEMA = 1;
const SUB_POS_MAX = 20;                 // 最多記 20 個網站，超過丟 at 最舊的（支援的主機不到 10 個，只是「不會無限長大」的保險）
const SUB_POS_EDGE_PX = 4;              // 字幕框整個留在可停留範圍內、離邊至少 4px（不允許露一部分：範圍外是視窗外或會裁切的播放器外，看不到）
const SUB_POS_SCALE = 10000;            // 比例取到小數 4 位：萬分之一的播放器大小在 4K 全螢幕也不到 1px
const LIVE_SAFE_BOTTOM_PX = 56;         // 播放器底往上這麼高、播放器寬的一條帶子是 YouTube／Twitch 的控制列與進度條（暫定，真機量）
// 直播（live|）存的比例相對影片可見矩形，可以在影片外（影片上方 b>1、下方 b<0、左右 x<0 或 x>1）。這個上限只用來擋壞值、不是位置限制：
// 位置限制只有放開當下「框在可停留範圍（視窗）內」的像素夾限。比例超過它＝影片可見矩形小到只剩幾個像素，這次不存
const LIVE_POS_RATIO_MAX = 100;
const SUB_POS_KEY_RE = /^(?:live|pv)\|[a-z0-9.-]{1,253}$/;

// 儲存鍵：live｜pv＋主機名稱（小寫）；不合格式回 ''
function subPosKeyOf(kind, hostname) {
  if (kind !== 'live' && kind !== 'pv') return '';
  const key = `${kind}|${typeof hostname === 'string' ? hostname.toLowerCase() : ''}`;
  return SUB_POS_KEY_RE.test(key) ? key : '';
}

// 一筆位置，都要是有限數字：Prime Video（pv|）x ∈ [0, 1]、b ∈ [-1, 1]；直播（live|）絕對值 ≤ LIVE_POS_RATIO_MAX。不合格回 null
function subPosOf(e, key) {
  if (!isObj(e)) return null;
  const live = typeof key === 'string' && key.startsWith('live|');
  const ok = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const M = LIVE_POS_RATIO_MAX;
  return (live ? ok(e.x, -M, M) && ok(e.b, -M, M) : ok(e.x, 0, 1) && ok(e.b, -1, 1)) ? { x: e.x, b: e.b } : null;
}

// 整份的 sites（版本不對、壞掉回 null＝全部預設）
function subPosSites(raw) {
  const o = storedObjectOf(raw);
  return o && o.v === SUB_POS_SCHEMA && isObj(o.sites) ? o.sites : null;
}

function readSubPos(raw, key) {
  const sites = subPosSites(raw);
  if (!sites || typeof key !== 'string' || !SUB_POS_KEY_RE.test(key) || !hasOwnKey(sites, key)) return null;
  return subPosOf(sites[key], key);
}

// 寫一筆（pos 是 null＝刪掉）並回新的 JSON；壞掉的舊筆數順手丟掉，超過上限丟 at 最舊的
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

// 字幕層大小與可停留範圍（沒給 area＝整個字幕層）；量不到（不是正數）回 null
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

// 夾限：字幕框整個留在可停留範圍內、離邊 4px；底邊另有下限 minBottom（距字幕層底；沒給＝沒有）。
// 框比範圍寬 → 水平正中；框比範圍高 → 用底邊下限。量不到回 null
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

// 像素 → 要存的比例（相對可停留範圍；小數 4 位、夾在 0–1）；量不到回 null
function subPosRatio(cx, bottom, o) {
  const f = subPosFrame(o);
  if (!f || !Number.isFinite(cx) || !Number.isFinite(bottom)) return null;
  const r = (v) => Math.min(Math.max(Math.round(v * SUB_POS_SCALE) / SUB_POS_SCALE, 0), 1);
  return { x: r((cx - f.area.left) / f.aw), b: r((bottom - (f.H - f.area.bottom)) / f.ah) };
}

// 存的比例 → 像素（還沒夾限）；量不到或比例不合格回 null
function subPosPixels(pos, o) {
  const f = subPosFrame(o);
  const p = subPosOf(pos);
  if (!f || !p) return null;
  return { cx: f.area.left + p.x * f.aw, bottom: f.H - f.area.bottom + p.b * f.ah };
}

// ---- 語音字幕拖出影片範圍（plans/imt-lite-live-caption-ux.md 設計 A）：比例相對錨點（字幕層＝影片可見矩形），可停留範圍可以大很多 ----
// 錨點和 v1 直播的「可停留範圍＝字幕層」相同，所以舊的直播位置換出來的像素不變。

// 像素 → 要存的比例（相對字幕層；小數 4 位、不夾在 0–1）；量不到、比例超過 LIVE_POS_RATIO_MAX（壞值）回 null
function subPosAnchorRatio(cx, bottom, o) {
  const f = subPosFrame(o);
  if (!f || !Number.isFinite(cx) || !Number.isFinite(bottom)) return null;
  const r = (v) => Math.round(v * SUB_POS_SCALE) / SUB_POS_SCALE;
  const x = r(cx / f.W);
  const b = r(bottom / f.H);
  return Math.abs(x) <= LIVE_POS_RATIO_MAX && Math.abs(b) <= LIVE_POS_RATIO_MAX ? { x, b } : null;
}

// 存的比例（相對字幕層）→ 像素（還沒夾限）；量不到或比例不合格回 null
function subPosAnchorPixels(pos, o) {
  const f = subPosFrame(o);
  const p = subPosOf(pos, 'live|');
  if (!f || !p) return null;
  return { cx: p.x * f.W, bottom: p.b * f.H };
}

// 框在可停留範圍裡放得下（只看上下，離邊 4px）。直播的預設位置用它判斷要不要臨時夾回視窗內
function subPosFitsY(o) {
  const f = subPosFrame(o);
  if (!f) return false;
  const bh = Math.max(0, finiteOr(o.boxH, 0));
  const b = finiteOr(o.bottom, NaN);
  return Number.isFinite(b) && b >= f.H - f.area.bottom + SUB_POS_EDGE_PX && b + bh <= f.H - f.area.top - SUB_POS_EDGE_PX;
}

// 預設版面的 .stack 寬（LAYER_CSS 的 left:4%;right:4%）；拖過的位置也用它當最寬（換行點不受字幕拖到哪裡影響）
const SUB_STACK_WIDTH_PCT = 92;

// 框整個在可停留範圍裡放得下（上下左右，離邊 4px）。直播的預設位置用它判斷要不要臨時夾回視窗內
function subPosFits(o) {
  const f = subPosFrame(o);
  if (!f || !subPosFitsY(o)) return false;
  const bw = Math.max(0, finiteOr(o.boxW, 0));
  const cx = finiteOr(o.cx, NaN);
  return Number.isFinite(cx) && cx - bw / 2 >= f.area.left + SUB_POS_EDGE_PX && cx + bw / 2 <= f.area.right - SUB_POS_EDGE_PX;
}

// 控制列帶避開：band＝播放器盒子在字幕層座標的 { left, right, bottom }（bottom 往下為正；有黑邊時比字幕層底低）。
// 帶子＝播放器底往上 LIVE_SAFE_BOTTOM_PX、播放器寬。字幕框和帶子左右、上下都重疊 → 放到較近的一邊：帶子上方（底邊＝帶子上緣），
// 或整個在播放器下方（框頂＝播放器底下 4px）；只用整個放得進可停留範圍的那邊，兩邊都放不進就不移（看得到字幕優先於不擋控制列）
function subPosAvoidBand(o) {
  const cx = finiteOr(o && o.cx, NaN);
  const bottom = finiteOr(o && o.bottom, NaN);
  const same = { cx, bottom };
  const f = subPosFrame(o);
  const band = o && isObj(o.band) ? o.band : null;
  if (!f || !band || !Number.isFinite(cx) || !Number.isFinite(bottom)) return same;
  const bw = Math.max(0, finiteOr(o.boxW, 0));
  const bh = Math.max(0, finiteOr(o.boxH, 0));
  const lo = f.H - finiteOr(band.bottom, NaN);   // 帶子底（＝播放器底）距字幕層底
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

// 畫面上的位置：先夾在可停留範圍內 → 避開控制列帶（有給 band）→ 最後再夾一次（避開之後一定還在範圍內）。量不到回 null
function subPosPlace(o) {
  const c = subPosClamp(o);
  if (!c) return null;
  const a = subPosAvoidBand({ ...o, cx: c.cx, bottom: c.bottom });
  return subPosClamp({ ...o, cx: a.cx, bottom: a.bottom });
}

// 字級像素（取到 0.1px）：畫面寬 × 2.6% × fontPercent/100
function subtitleFontPx(pictureW, fontPercent) {
  const w = Math.max(0, finiteOr(pictureW, 0));
  const pct = finiteOr(fontPercent, 100);
  return Math.round(w * BASE_FONT_RATIO * pct * 10 / 100) / 10;
}

function bgColorOf(bgOpacity) {
  const op = Math.min(Math.max(finiteOr(bgOpacity, 60), 0), 100);
  return `rgba(0, 0, 0, ${op / 100})`;
}

// 停用網站清單的一筆（設定頁原樣存的網址或網域）→ 主機名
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

// 主機名相同或是清單網域的子網域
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

// /api/settings → 腳本要的欄位（逐欄驗證）；不複製通行碼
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
    // 號碼牌模式下排程器的在飛上限：伺服器接受 1–16，腳本最多用 4
    concurrency: Math.min(intIn(s.concurrency, 1, 16, 2), 4),
  };
}

// 功能狀態：'on'｜'off'｜'unknown'（設定還沒讀到）
function featureDecision(o) {
  const p = isObj(o) ? o : {};
  if (p.userEnabled === false) return { state: 'off', reason: 'user-off' };
  if (!isObj(p.view)) return { state: 'unknown', reason: 'settings-pending' };
  if (!p.view.primeVideo) return { state: 'off', reason: 'primevideo-off' };
  if (siteDisabled(p.hostname, p.view.disabledSites)) return { state: 'off', reason: 'site-disabled' };
  return { state: 'on', reason: 'enabled' };
}

// 字幕區塊要不要顯示（顯示時才藏原生字幕）；第一個不符的就是原因
function overlayDecision(o) {
  const p = isObj(o) ? o : {};
  if (p.dead) return { show: false, reason: 'error' };
  if (p.feature !== 'on') return { show: false, reason: p.feature === 'unknown' ? 'settings-pending' : 'disabled' };
  if (!p.playerOpen) return { show: false, reason: 'player-closed' };
  if (p.ad) return { show: false, reason: 'ad' };
  if (!p.hasCues) return { show: false, reason: 'no-subtitles' };
  if (p.skipped) return { show: false, reason: 'skipped' };
  // 片中廣告後偏移不可信（跳轉、廣告長度不合理）：樣本重新確認前不顯示譯文、露出原生字幕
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

// 目前顯示的句子中，最早開始的那句已經開始多久（毫秒）；沒有句子回 null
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

// 排程狀態 → 提示鍵（null＝不提示）
function toastKeyForStatus(st) {
  const s = isObj(st) ? st : {};
  if (s.state === 'stopped') {
    if (s.stopReason === 'auth') return 'badToken';
    if (s.stopReason === 'isolation') return 'isolationFailed';
    if (s.stopReason === 'claudeLogin' || s.stopReason === 'claudeMissing') return claudeIssueKey(s.stopReason);
    if (s.stopReason === 'plamo') return 'plamoUnavailable';
    if (s.stopReason === 'google') return 'googleUnavailable';   // 影片字幕選了 Google 而 Google 掛掉（以前停下卻不提示）
    if (s.stopReason === 'scriptOld') return 'scriptTooOld';
    if (s.stopReason === 'unreachable' || s.stopReason === 'shutdown') return 'serverDown';
    return null;
  }
  if (s.state === 'partial') return 'partialFailed';
  if (s.state === 'translating') return 'translating';
  return null;
}

// /api/settings 的結果：{ ok:true } 或 { ok:false, issue, retry:'poll'（15 秒再讀）|'credential'（等通行碼變了）}
function settingsOutcome(o) {
  const p = isObj(o) ? o : {};
  if (!p.hasCredential) return { ok: false, issue: 'notPaired', retry: 'credential' };
  const status = finiteOr(p.status, 0);
  if (status === 401 || status === 403) return { ok: false, issue: 'badToken', retry: 'credential' };
  if (status === 200 && isObj(p.json) && isObj(p.json.settings)) return { ok: true };
  return { ok: false, issue: 'serverDown', retry: 'poll' };
}

// 手動貼上的通行碼：16–512 個可見 ASCII 字元（config.js 要求至少 16）
function isPlausibleToken(s) {
  return typeof s === 'string' && /^[\x21-\x7e]{16,512}$/.test(s);
}

// ---- 網頁文字翻譯（純邏輯；plans/imt-lite-m3-webpage.md 設計第 4、5、7、8、10 節）：不碰網頁、時間由參數傳入 ----

const WEB_SYNC_PATH = '/translate/webpage';
const WEB_SUBMIT_PATH = '/translate/webpage/submit';
const WEB_POLL_PATH = '/translate/webpage/poll';
const WEB_RESULT_FIELD = 'items';
// 每批大小（plans/imt-lite-speed.md 項目 C）：一批的時間和輸出長度成正比（實測 8 段約 1.9 秒、20 段約 3.3 秒），
// 批小一點第一批就早一點出來；瀏覽器端已能並行送（makeParallelXhr），批數變多不會排隊。
// 帶標記的段落另外限每批標記總數：批越大，標記越容易對錯位置（主詞跑進冠詞那格），而「每格非空」的檢查擋不住這種錯。
const WEB_BATCH_MAX_ITEMS = 8;            // 每批最多幾段（逐節點退路一段送多筆：照筆數算）
const WEB_BATCH_MAX_CHARS = 1600;         // 每批合計最多幾個字元；超過的單段自己一批
const WEB_BATCH_MAX_MARKS = 24;           // 每批帶標記段落的標記（文字節點）總數上限；單段超過的自己一批
const WEB_ITEM_MAX_CHARS = 4000;          // 單段上限（與伺服器 MAX_ITEM_CHARS 相同）；超過的段落略過
const WEB_BATCH_ITEMS_LIMIT = 60;         // maxItems 參數的上限＝伺服器 MAX_ITEMS
const WEB_BATCH_CHARS_LIMIT = 20000;      // maxChars 參數的上限＝伺服器 MAX_TOTAL_CHARS
const WEB_ACTIVE_UNTIL_MS = 2 * 60 * 60 * 1000;    // 連續翻譯：最後一次翻譯後多久失效（每次翻譯往後延）
const WEB_ACTIVE_HARD_MS = 12 * 60 * 60 * 1000;    // 連續翻譯：親手啟動後最多多久（不延）
const WEB_ACTIVE_MAX = 50;                // 連續翻譯清單最多幾筆
const WEB_PAGE_BUDGET_CHARS = 100000;     // 每頁累計送出超過這個字元數就暫停
const BALL_DRAG_THRESHOLD_PX = 5;         // 位移超過這個才算拖曳（否則是點擊）
const BALL_EDGE_MARGIN_PX = 8;            // 球離視窗上下緣至少留這麼多
const BALL_DEFAULT_TOP_PERCENT = 50;      // 沒存過位置（或存的值不對）時球的上緣在視窗高度的 50%
const SETTINGS_CACHE_SCHEMA = 1;
const WEB_SCOPES = Object.freeze(['main', 'main-and-sidebar', 'all']);
const DEFAULT_WEBPAGE = Object.freeze({
  scope: 'main', continuous: true, autoTranslate: false, minChars: 2, immediateChars: 4999, translateToBottom: false,
});
const DEFAULT_FLOATING_BALL = Object.freeze({ enabled: true, side: 'right', opacity: 85, hiddenSites: Object.freeze([]) });

// 空白壓縮：擷取段落與比對「有沒有被網頁改掉」都用這一個，才不會因空白不同誤判
function normalizeWebText(s) {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
}

// 字元分佈：漢字、假名、諺文逐字計，拉丁等字母一個詞算一個（中文夾英文識別字時仍以漢字為主）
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

// 不是拉丁字母的語言：標記成這些語言的頁面上出現的英文段落，仍照文字本身判斷
const NON_LATIN_LANGS = new Set(['zh', 'ja', 'ko', 'ru', 'uk', 'be', 'bg', 'sr', 'mk', 'el', 'ar', 'fa', 'ur', 'he', 'yi',
  'hi', 'mr', 'ne', 'bn', 'pa', 'gu', 'ta', 'te', 'kn', 'ml', 'si', 'th', 'lo', 'km', 'my', 'ka', 'hy', 'am', 'mn']);

function primaryLangOf(tag) {
  return typeof tag === 'string' ? tag.trim().toLowerCase().split(/[-_]/)[0] : '';
}

// 已經是目標語言 → 不翻。langHint 是 ja* 時漢字句當日文；標成其他拉丁語言的當那個語言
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
// 表情符號序列的組成字元：判斷「有沒有字母」前先拿掉（「ℹ️」的 U+2139 屬字母類）
const EMOJI_PARTS_RE = /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}\u20E3\u{1F1E6}-\u{1F1FF}]/gu;

// 一段文字要不要略過（設計第 4 節）：回原因 empty｜short｜url｜mention｜no-letters｜target-lang，要翻回 null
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
// 最上層頁送網頁翻譯時另送分頁標題 pageTitle：Claude 引擎的短段落用來判斷主題、分辨同音詞（い＝胃）。
// 伺服器只對「短、沒帶 kind、純文字」的段落用它（webpage.js titleApplies），快取分頁面存；Google、PLaMo 不送。
// 送出上限（和字幕作品名 TITLE_MAX_CHARS 同值，但分開命名、不互相牽動）；伺服器收到 500 為止
const WEB_PAGE_TITLE_MAX_CHARS = 200;
// 「短段落」的門檻：壓空白、去頭尾後以 code point 計 ≤ 20 才帶標題（和伺服器 TITLE_CONTEXT_MAX_CHARS 同值，測試把關兩邊一致）
const WEB_TITLE_CONTEXT_MAX_CHARS = 20;
const WEB_TITLE_CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const WEB_TITLE_UNREAD_RE = /^(?:[(（]\s*\d{1,3}\+?\s*[)）]\s*)+/;   // 開頭連著好幾個未讀數一起去（冪等，同伺服器）
// 分頁標題 → 要送的字串（可能是空字串）：和伺服器 normalizePageTitle 同一套（控制字元換空白、壓連續空白、去頭尾、
// 去開頭的未讀數「(3) 」，連著的一起去、冪等），最後超過 WEB_PAGE_TITLE_MAX_CHARS 就截斷（不切斷代理對）。
// 也拿來判斷「標題變了沒」：聊天、社群網站的「(3) → (4)」不算變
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
// 送出的一筆 item 適不適合帶標題（和伺服器 titleApplies 同一套）：純文字（沒有 marks、units、frag）、沒有 kind、
// 壓空白後 1 到 WEB_TITLE_CONTEXT_MAX_CHARS 個 code point
function webTitleApplies(it) {
  if (!isObj(it) || typeof it.text !== 'string' || it.marks || it.units || it.frag === true || it.kind) return false;
  const n = Array.from(it.text.replace(/\s+/g, ' ').trim()).length;
  return n >= 1 && n <= WEB_TITLE_CONTEXT_MAX_CHARS;
}

// 一段的長度：給了 chars 就用，否則 UTF-16 長度（同伺服器）
function webItemChars(it) {
  if (typeof it.chars === 'number' && Number.isFinite(it.chars) && it.chars >= 0) return it.chars;
  return typeof it.text === 'string' ? it.text.length : 0;
}

// 分批（設計第 5 節）：urgent 另成批在前；每批 ≤ maxItems 筆、≤ maxChars 字元、≤ maxMarks 個標記；單段超過 4000 略過。
// it.n：這一段實際送幾筆（僅譯文模式的逐節點退路一段送多筆；沒給＝1），算進每批筆數；超過每批筆數上限的自成一批
// it.marks：這一段送出的標記總數（帶標記的送法才有；沒給＝0）；超過每批標記上限的自成一批
// it.units：行內重排的單位數（帶 units 的送法才有；沒給＝0），同樣算進每批標記總數。
// 帶 marks 與帶 units 的段落不放同一批（伺服器兩種各用各的系統提示，混在一起回 400）；兩種都不帶的可以和任一種同批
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
    (it.urgent === true ? urgentList : normalList).push({ id: it.id, chars, n, marks, fmt: units ? 'u' : marks ? 'm' : '' });
  }
  const batches = [];
  for (const [list, urgent] of [[urgentList, true], [normalList, false]]) {
    let cur = null;
    let count = 0;
    let marks = 0;
    let fmt = '';   // 這一批已有的標記種類（'m'＝帶 marks、'u'＝帶 units）
    const close = () => {
      if (cur) batches.push(cur);
      cur = null;
      count = 0;
      marks = 0;
      fmt = '';
    };
    for (const x of list) {
      if (x.chars > maxChars || x.n > maxItems || x.marks > maxMarks) {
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

// 譯文要與送出的逐段對應（數量、順序、id），不符回 null
function matchWebItems(sent, res) {
  const list = Array.isArray(sent) ? sent : [];
  if (!Array.isArray(res) || res.length !== list.length) return null;
  const out = [];
  for (let k = 0; k < list.length; k++) {
    const r = res[k];
    const s = list[k];
    if (!isObj(r) || !isObj(s) || String(r.id) !== String(s.id) || typeof r.text !== 'string') return null;
    // fallback:true＝伺服器（本機 PLaMo）翻不出來、退回原文：呼叫端不記進對照表、不當完成
    // inline:true＝帶 units 的段落、譯文的標記合格（行內重排）；沒有這個記號的回應是不認得 units 的舊伺服器翻的
    const o = r.fallback === true ? { id: s.id, text: r.text, fallback: true } : { id: s.id, text: r.text };
    if (r.inline === true && r.fallback !== true) o.inline = true;
    out.push(o);
  }
  return out;
}

// 同步端點的回應 → { ok, items, cached } 或 { ok:false, error }。404＝舊伺服器沒有網頁翻譯 → { kind: 'outdated' }
// （提示要更新、不重試）；其他錯誤與傳輸層同形狀
function webSyncOutcome(raw) {
  const r = isObj(raw) ? raw : { status: 0, failure: 'network' };
  if (r.failure) return { ok: false, error: { kind: String(r.failure) } };
  const status = Number(r.status) || 0;
  if (status === 404) return { ok: false, error: { kind: 'outdated' } };
  if (status === 200 && isObj(r.json) && Array.isArray(r.json.items)) {
    const out = { ok: true, items: r.json.items, cached: r.xCache === 'HIT' };
    if (r.json.noInline === true) out.noInline = true;   // 這次的引擎或設定不收行內重排（只有這時才有這個鍵）
    if (fallbackEngineOf(r.json)) out.fallback = fallbackEngineOf(r.json);   // 暫時改用的引擎（只有這時才有這個鍵）
    return out;
  }
  const e = { kind: 'http', status, code: errorCodeOf(r.json) || '' };
  if (r.keyHash !== undefined) e.keyHash = r.keyHash;
  return { ok: false, error: e };
}

// 'outdated' → 停止；其餘照字幕的 stopReasonOf
function webStopReasonOf(err) {
  return errorParts(err).kind === 'outdated' ? 'outdated' : stopReasonOf(err);
}

function classifyWebError(err) {
  return errorParts(err).kind === 'outdated' ? 'stop' : classifyError(err);
}

// 整批 INVALID_MODEL_JSON 且多於 1 段：拆成單段各送一次
function shouldSplitWebBatch(err, itemCount) {
  return typeof itemCount === 'number' && itemCount > 1 && errorParts(err).code === 'INVALID_MODEL_JSON';
}

// 譯文和送翻的原文去頭尾空白後完全相同（品牌名、縮寫）：不顯示譯文、不換字
function isSameWebTranslation(src, tr) {
  return typeof src === 'string' && typeof tr === 'string' && src.trim() === tr.trim();
}

// ---- 僅譯文模式的原地換字：行內標記（plans/imt-lite-web-redesign.md 核心 2、修訂 2、3）----
// 一段有多個文字節點時，每個節點一對 ⟦i⟧…⟦/i⟧（i 從 1 起、依 DOM 順序），送出時帶 marks＝節點數；只有一個節點送純文字。
// 譯文回來依標記寫回各自的節點；標記不合格 → 逐節點各自翻（短文字、無標記）。規則與伺服器 webpage.js 的 splitMarked 相同。
const WEB_MARK_MAX = 60;   // 一段最多幾個文字節點（＝伺服器 MAX_MARKS 與每批上限：逐節點退路一次送得完）
// 行內單位裡又夾格式、整個當一個可翻單位時（plans/yakuru-inline-nested-unit.md），PLaMo 的單位文字最多幾個字：
// 整個 <a i=k>…</a> 在伺服器切片時不可切（HTML_ATOM_RE），取伺服器 plamo-translate.js 的 CALLER_LIMITS.webpage.maxChunkChars（400）的一半
const WEB_PLAMO_UNIT_MAX = 200;
const WEB_MARK_TOKEN_RE = /⟦(\/?)(\d{1,3})⟧/g;
const WEB_MARK_CHAR_RE = /[⟦⟧]/;
const WEB_MARK_ESC_RE = /[〚〛]/;
const WEB_LETTER_RE = /\p{L}/u;

// tmpl：文字節點的序號與空白（' '）依 DOM 順序；segs：各節點的文字（已壓空白）。
// 回 { text, marks, esc }（marks 0＝一個節點、純文字）；原文的 ⟦⟧ 先換成 〚〛（esc），同段也有 〚〛 換不回來 → null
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

// 譯文 → 各節點的譯文（和 segs 一樣多段）；不合格回 null。一個節點：整段去頭尾空白（空的不合格）。
// 多個：標記依 1..n 成對、依序、不巢狀，不得殘留 ⟦⟧；標記之間的非空白文字併進前一段（第一對之前的併進第一段）；
// 原本有字母的段不可變空（連結、按鈕不能沒有字）。esc：換回 ⟦⟧。
// must（陣列，可省略）：給了就只有 must[i] 為真的段不可變空（行內元素裡的字），其餘可以空（虛詞在譯文裡沒有對應的字），
// 但有字母的段不能全空；沒給＝有字母的段都不可空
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

// 原地換字的節點交界：英文原文留在節點頭尾的詞間空白，換成中日文後是多的（「全電動汽車 ，針對」）。
// a＝交界前的文字、b＝交界後的文字：任一側是全形標點、或兩側都是中日文字 → true（不留空白）；有一側是英數字就留
const WEB_CJK_CHAR_RE = /[⺀-⿟぀-ヿ㐀-䶿一-鿿豈-﫿]/;
const WEB_CJK_PUNCT_RE = /[　-〿！-／：-＠［-｀｛-･]/;
function webTightEdge(a, b) {
  const x = String(a === undefined || a === null ? '' : a).slice(-1);
  const y = String(b === undefined || b === null ? '' : b).charAt(0);
  if (!x || !y) return false;
  return WEB_CJK_PUNCT_RE.test(x) || WEB_CJK_PUNCT_RE.test(y) || (WEB_CJK_CHAR_RE.test(x) && WEB_CJK_CHAR_RE.test(y));
}

// 這個文字節點的譯文可不可以是空的：只有短的虛詞片段可以（An、of the、released after the；中日文 6 個字以內）。
// 有句尾標點、超過 4 個詞或 30 個字的是實質內容（警語、整句），不可以空（Codex：整句被清空）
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

// 各節點的譯文依 tmpl 的空白接回一整段（雙語模式、切換顯示方式用）
function webMarkJoin(tmpl, segs) {
  const list = Array.isArray(segs) ? segs : [];
  const out = [];
  let gap = false;
  for (const tok of Array.isArray(tmpl) ? tmpl : []) {
    if (typeof tok !== 'number') { gap = true; continue; }
    const v = String(list[tok] === undefined ? '' : list[tok]);
    if (v === '') continue;
    if (gap && out.length && !webTightEdge(out[out.length - 1], v)) out.push(' ');   // 兩側都是中日文（或有全形標點）就不留空白
    gap = false;
    out.push(v);
  }
  return out.join('');
}

// ---- 行內元素重排（plans/imt-lite-web-inline-reorder.md；伺服器 webpage.js 的 splitInline／inlineOk）----
// 只標「行內元素單位」（連結、粗體、引用編號），單位之間的字不標、讓模型自由寫；譯文回來照標記出現的先後搬元素。
// 送出時 item 帶 units＝單位數（和 marks／keep／frag 互斥；同一批不可同時有帶 marks 與帶 units 的段落）。
// 有原樣單位（程式碼、按鍵、引用編號：畫面上照原文、不採用譯文）時另帶 asIs＝那些單位的編號（1 起算、由小到大；
// plans/imt-lite-web-inline-keep.md）：Google 路徑的伺服器照它送 translate="no"、用和 webInlineDecode 同一套規則驗；
// Claude、PLaMo 路徑收下不用；舊伺服器收下忽略（不回 400）。

// 引用標記：<sup> 裡的字合起來是「[＋最多 20 個字＋數字＋]」（[注釈 1]、[note 2]、[nb 3]）。只在這個元素有好幾個文字節點時問
// （inlineEligible）：是 → 整個當原樣單位（不翻、跟著搬）。[citation needed] 這種沒有編號的說明不算（它要翻）
const WEB_CITE_MARK_RE = /^\[[^[\]]{0,20}\d{1,4}\]$/;
function webCiteMark(tag, texts) {
  if (String(tag).toUpperCase() !== 'SUP' || !Array.isArray(texts)) return false;
  return WEB_CITE_MARK_RE.test(texts.map((s) => String(s)).join('').replace(/\s+/g, ''));
}

// 公式樣的行內單位（plans/yakuru-formula-units.md）：O₂、N_A、10²³ mol⁻¹、¹²C、L^p、字母註腳 [a]。
// 這種單位合併成一格會把 10⁶ 壓成 106（nestedHost 因此不收），一格一格照順序填（舊格式）又常被模型照中文語序搬亂；
// 當原樣單位（不翻、不寫、整個跟著搬）上下標就留在原位。nodes＝單位裡每個文字節點的 { text, code, script }（照網頁上的先後；
// script＝'sup'／'sub'（在 SUP／SUB 底下，巢狀時看最近的那一層）或 false；節點前面有空白時 text 以空白開頭）。全部成立才算：
// 2 個以上節點、沒有程式碼；有上下標節點或「沒字母但有數字」的節點；沒有上下標節點、單位裡又有空白時，字母串都只能是 1 個字母（n = 1、p ≠ 2 可以，Buy 1 Get 2、May 1 不行；40|20|Ca 沒有空白照下面的規則）；
// 去空白後最多 WEB_FORMULA_MAX 個字；字母都是拉丁或希臘字母（µ 算希臘字母）；
// 連續字母（跨節點相連的算同一串，上下標節點與一般節點之間不相連）：超過 3 個不算；2～3 個的在上下標裡可以；不在上下標裡的：
// 全小寫 → 要在 WEB_FORMULA_WORDS（單位／函數名）裡而且後面緊接上下標節點（mol⁻¹、sin²；the¹、bar¹ 不行）；
// 3 個字母含大寫 → 一律不算（元素符號最多兩個字母；ATP、USA、BUY¹、MeV 不行）；
// 2 個字母含大寫／希臘字母 → 可以（CO、pH、eV、µM），但後面緊接內容是純整數的上標（註腳數字）、前面又沒緊貼上下標或數字時不算
// （UK¹、NO¹、TV² 不行；CO₂、Ca²⁺、OH⁻、⁴⁰Ca 可以）
// ——擋掉一般短詞與帶註腳數字的短詞（判錯的代價是那個單位留原文）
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
  const single = !nodes.some((n) => n.script) && nodes.some((n) => /\s/.test(String(n.text)));   // 只准單一字母
  // 攤成一串字元，記每個字在哪個節點
  const chars = [];
  nodes.forEach((n, k) => { for (const ch of Array.from(String(n.text))) chars.push({ ch, k, script: n.script || false }); });
  let i = 0;
  while (i < chars.length) {
    if (!/\p{L}/u.test(chars[i].ch)) { i++; continue; }
    let j = i;
    while (j + 1 < chars.length && /\p{L}/u.test(chars[j + 1].ch) && !chars[j + 1].script === !chars[i].script) j++;   // 上標與下標彼此相連（照種類以前的行為）
    const run = chars.slice(i, j + 1);
    if (run.some((c) => !/[\p{Script=Latin}\p{Script=Greek}\u00B5]/u.test(c.ch))) return false;
    if (run.length > 3 || (single && run.length > 1)) return false;
    if (run.length > 1 && !chars[i].script) {
      const big = run.filter((c) => /\p{Lu}|\p{Script=Greek}|\u00B5/u.test(c.ch)).length;
      const prev = chars[i - 1];
      const next = chars[j + 1];
      if (big === 0) {
        // 全小寫：名單裡的字，而且緊接著下一個節點的開頭、那個節點在上下標底下
        const word = run.map((c) => c.ch).join('');
        if (!WEB_FORMULA_WORDS.has(word) || !next || !next.script || next.k === chars[j].k || /\s/.test(next.ch)) return false;
      } else if (run.length === 3) {
        return false;   // 3 個字母含大寫：不算符號
      } else {
        // 2 個字母含大寫／希臘字母：後面緊接註腳數字（內容是純整數的上標）、前面又沒緊貼上下標或數字 → 不算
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
// 縮寫表：伺服器 plamo-translate.js 的 G_ABBR 的複本（測試比對兩份相同）
const WEB_SENT_ABBR = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'no', 'vs', 'etc', 'inc', 'ltd', 'co', 'jr', 'sr', 'fig', 'al', 'cf',
  'approx', 'mt', 'gen', 'col', 'lt', 'sgt', 'capt', 'rev', 'vol', 'pp', 'ed', 'eds', 'est', 'ca',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'gov', 'sen', 'rep', 'pres', 'maj', 'cmdr',
  'adm', 'ft', 'corp', 'bros', 'ch', 'sec', 'figs', 'op', 'fl', 'lit', 'nos', 'eq', 'nr', 'str', 'ibid', 'viz', 'resp', 'incl',
  'trans', 'esp', 'calif', 'messrs', 'assn',
  'sog', 'vgl', 'inkl', 'zzgl', 'evtl', 'ggf', 'bzgl', 'engl', 'lat', 'geb', 'gest',
  'им', 'ул', 'пл', 'проф', 'акад', 'св', 'см', 'др', 'тыс']);
const WEB_SENT_END_RE = /([.!?。！？]+)(["'”’)\]」』）]*)$/;

// 縮寫（同伺服器 googleAbbr）：一個字母；在表裡；或大寫開頭而且不超過 4 個字母（Gov.、Capt.；代價是 IBM. 這種少切）
function webSentAbbr(word) {
  const len = Array.from(word).length;
  if (len === 0) return false;
  return len === 1 || WEB_SENT_ABBR.has(word.toLowerCase()) || (/^\p{Lu}/u.test(word) && len <= 4);
}

// 節點的字 text 以句末結束、而且可以當句尾（next＝下一個不是引用編號的節點的字；gap＝中間有空白）。
// 中日文的 。！？ 一律算；. ! ? 要有空白、下一個字不是小寫或數字開頭；句點前的詞是縮寫、帶點的短詞（i.e、U.S）、1～2 位數字不算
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

// 切句段。texts＝各文字節點壓過空白的字；tmpl 同 webMarkEncode；info[i]＝{ top（在第幾個直屬子節點）, cite（屬於引用編號）}。
// 回 [[s, e], …]（節點範圍、左閉右開，接起來蓋滿 0..n、至少 2 段、每段 1～WEB_MARK_MAX 個節點）；切不出來回 null。
// 切點 k（下一段從節點 k 起）只落在直屬子節點之間、而且 k 不是引用編號（引用編號跟著前一句）：每個句尾都切；
// 超過 WEB_MARK_MAX 的一句再取範圍內最後一個逗號類（, ; : ， ； ：）切點，沒有再取空白切點，再沒有 → null。
// 沒有字母的段（只有引用編號、數字、符號）併進前一段（第一段併進下一段），併了會超過上限就留著。
// 每句一段、不把相鄰的句子併起來：併句會讓帶上下標的句子拖累同段的其他句子不能用新格式，真機量起來更慢、舊格式失敗更多
// （plans/yakuru-web-sentence-split.md「使用者意見後的調整」）。stat（可省略）填 { soft, gap }：用到逗號類、空白切點的次數
function webSentencePieces(texts, tmpl, info, stat0) {
  const stat = isObj(stat0) ? stat0 : {};
  stat.soft = 0;
  stat.gap = 0;
  const n = Array.isArray(texts) ? texts.length : 0;
  if (n < 2 || !Array.isArray(info) || info.length !== n || !Array.isArray(tmpl)) return null;
  const gapAfter = new Array(n).fill(false);   // 節點 i 和下一個節點之間有空白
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
  // 沒有字母的段：併進前一段（第一段併進下一段）；併了超過上限就留著
  const wordy = ([s, e]) => { for (let i = s; i < e; i++) if (!info[i].cite && WEB_LETTER_RE.test(String(texts[i]))) return true; return false; };
  const out = [];
  for (const sg of segs) {
    const prev = out[out.length - 1];
    if (prev && !wordy(sg) && sg[1] - prev[0] <= WEB_MARK_MAX) { prev[1] = sg[1]; continue; }
    out.push(sg.slice());
  }
  if (out.length >= 2 && !wordy(out[0]) && out[1][1] - out[0][0] <= WEB_MARK_MAX) out.splice(0, 2, [out[0][0], out[1][1]]);
  segs = out;
  // 整份再驗一次
  if (segs.length < 2) return null;
  let at = 0;
  for (const [s, e] of segs) {
    if (s !== at || e <= s || e - s > WEB_MARK_MAX) return null;
    at = e;
  }
  return at === n ? segs : null;
}

// tmpl／segs 同 webMarkEncode；unitOf[i]＝第 i 個文字節點屬於第幾個單位（0 起算、依網頁上的先後；段落直屬的文字是 -1）。
// 同一個單位的多個文字節點合成一段（引用編號 [17] 實際是三個文字節點）。空白照 tmpl：節點之間有空白才放一個，
// 單位頭尾的空白放在標記外面。回 { text, units, esc }；原文的 ⟦⟧ 先換成 〚〛（esc），同段也有 〚〛 換不回來 → null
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
  let open = -1;   // 目前開著的單位
  let units = 0;
  for (const tok of Array.isArray(tmpl) ? tmpl : []) {
    if (typeof tok !== 'number') { gap = true; continue; }
    const u = Number.isInteger(of[tok]) && of[tok] >= 0 ? of[tok] : -1;
    if (open !== -1 && u !== open) { out += `⟦/${open + 1}⟧`; open = -1; }
    if (gap && out) out += ' ';
    gap = false;
    if (u !== -1 && open === -1) {
      if (u !== units) return null;   // 單位要依序、連續出現
      out += `⟦${u + 1}⟧`;
      open = u;
      units++;
    }
    out += esc ? list[tok].replace(/⟦/g, '〚').replace(/⟧/g, '〛') : list[tok];
  }
  if (open !== -1) out += `⟦/${open + 1}⟧`;
  return { text: out, units, esc };
}

// 帶 units 的文字 → { units: string[n]（各單位標記裡的字，原樣）, free: string[n+1]（標記之間與頭尾的字）, order: number[n]（出現的先後，1 起算）}；
// 不合格回 null。規則同伺服器 splitInline：每個編號 1..n 恰好一次、成對、不巢狀、標記外不得殘留 ⟦⟧、編號不補零；
// strict（送出的原文）：編號由小到大、每個單位去空白後非空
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

// 原樣單位（不採用模型寫的字）的標記裡找原文——不管空白（fetch () 也算找到）。回 [起點, 長度]；找不到回 null
const WEB_INLINE_PROSE_RE = /[\p{L}\p{N}\p{Sm}]/u;   // 有實質內容的字：字母、數字、數學符號（伺服器 inlinePieceOk 同一套）
function webInlineFindOwn(own, raw) {
  const chars = Array.from(String(own).replace(/\s+/g, ''));
  if (!chars.length) return null;
  const m = new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s*'), 'u').exec(String(raw));
  return m ? [m.index, m[0].length] : null;
}
// 原樣單位的標記裡找不到原文、模型卻寫了帶字母的字 → 分不出是單純改寫（body → 正文）還是把旁邊的句子寫進來了
// （長度看不出來：識別字越長、能吞的字越多），用原文蓋掉就可能丟字 → 不合格、改用舊格式。照收的改寫只有兩種：
// 只有標點／數字的（[27] → 〔27〕）；原文和輸出都是一對括號包著的短標記（[note 1] → [註 1]、[17] → 〔十七〕：改寫的是標記自己）。
// 伺服器 inlineSwallowed 同一套（請求帶 asIs 時 Google 路徑也驗那些單位；其他情況只驗「原文沒有字母」的單位）
const WEB_INLINE_BRACKETED_RE = /^[[(（［〔【][^[\]()（）［］〔〕【】。．！？!?]{1,24}[\])）］〕】]$/u;
function webInlineSwallowed(own, raw) {
  if (webInlineFindOwn(own, raw)) return false;
  const r = String(raw).trim();
  if (!WEB_LETTER_RE.test(r)) return false;
  return !(WEB_INLINE_BRACKETED_RE.test(String(own).trim()) && WEB_INLINE_BRACKETED_RE.test(r));
}

// 帶 units 的譯文 → { flow, units, text }；不合格回 null（合不合格和伺服器 inlineOk 同一套，兩邊一致由測試把關：
// Google 路徑伺服器收下的這裡也收下。keep 指定的原樣單位，伺服器只有 Google 路徑照請求的 asIs 驗；Claude、PLaMo 路徑只有這裡驗）。
// out＝模型的輸出；src＝送出的那份編碼後原文整段（「原文標記外有實質內容時，輸出標記外不可全空」要看原文才判得出來）。
// - flow：輸出裡由左到右的順序，{ u: k }＝第 k 個單位（0 起算）、{ s: '字' }＝標記外的一段字（不會是空字串，可以只有一個空白）。
// - units[k]：第 k 個單位要顯示的字——原文有字母 → 譯文（去頭尾空白）；原文沒有字母（[17]、數字）→ 原文，不採用模型寫的。
//   keep[k] 為真（網頁上是原樣單位：程式碼、縮寫等，planInline 不會寫它）→ 也一律用原文，雙語模式的整段譯文才不會出現被模型改寫的識別字。
// - text：整段接起來的字（雙語模式用）。
// 空白：單位內容的頭尾空白先移到相鄰的標記外文字（⟦1⟧Hello ⟦/1⟧⟦2⟧world⟦/2⟧ 才不會黏成 Helloworld），再把連續空白壓成一個；
// 整段頭尾的空白不要；交界兩側都是中日文（或有全形標點）時不留空白（webTightEdge）。esc：換回 ⟦⟧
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
  const shown = [];   // 依輸出的先後：各單位顯示的字
  let swallowed = false;
  b.order.forEach((num, j) => {
    const raw = b.units[num - 1];
    const own = a.units[num - 1].trim();
    const asIs = !WEB_LETTER_RE.test(own) || !!(keep && keep[num - 1]);
    // 原樣單位顯示原文、標記裡模型寫的字不用——模型把旁邊的句子寫進這對標記裡時（⟦1⟧fetch() 函式會拒絕⟦/1⟧），那些字會跟著不見：
    // 標記裡找得到原文 → 前後多出來的字移到相鄰的標記外；找不到而且寫了帶字母的字（webInlineSwallowed）→ 整段不合格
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
  // 原文標記外有實質內容 → 輸出標記外不可全空；只剩標點也算全空（整句被寫進連結裡、外面只留一個句號）。
  // 在上面把原樣單位裡多出來的字移出來之後才看（伺服器 Google 路徑對 asIs 的單位同樣先移再看；其他情況看的是移之前的，比這裡嚴）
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

// ---- 短字串的位置類別（伺服器 webpage.js 的 ITEM_KINDS、提示詞 webpage-v3）----
// 很短的介面文字（麵包屑的「ホーム」、表單的「数量」）單獨送去翻沒有上下文，容易翻錯；送出時附上這段字在網頁上的位置
// kind＝nav｜button｜label｜heading，其餘（一般內文、較長的段落）不帶。只送類別字樣：標籤、role、class、aria-label
// 只在瀏覽器裡用來判斷，不送出。
const WEB_KIND_MAX_CHARS = 30;   // 壓過空白後超過這個字數的段落不帶 kind
const WEB_KIND_LEVELS = 12;      // 從帶字的元素往上最多看幾層
const WEB_KIND_BUTTON_TAGS = new Set(['BUTTON', 'SUMMARY']);
const WEB_KIND_LABEL_TAGS = new Set(['LABEL', 'LEGEND', 'TH', 'DT', 'CAPTION', 'OPTION']);
const WEB_KIND_HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const WEB_KIND_NAV_TAGS = new Set(['NAV', 'HEADER', 'FOOTER']);
const WEB_KIND_BREADCRUMB_RE = /breadcrumb/i;

// 夠短才帶 kind（壓過空白後 1～WEB_KIND_MAX_CHARS 個字；帶標記的段落量不含標記的文字）
function webKindShort(text) {
  const s = normalizeWebText(text);
  return s !== '' && Array.from(s).length <= WEB_KIND_MAX_CHARS;
}

// info：{ text, chain }。chain[0]＝包住這段所有字的最內層元素，之後依序是它的祖先（到 body 之前；只看前 WEB_KIND_LEVELS 層），
// 每一層 { tag, role, cls（class 屬性）, label（aria-label）, link（是 a[href]）}。
// 整條鏈上有按鈕 → 'button'；否則有標籤類 → 'label'；否則有標題 → 'heading'；否則在導覽區、麵包屑或連結裡 → 'nav'；
// 都沒有、或文字太長 → undefined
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
// 畫不出提示字、或不該碰的 input 類型（password、hidden 之外的是沒有文字框的類型）
const WEB_PH_SKIP_TYPES = new Set(['password', 'hidden', 'checkbox', 'radio', 'file', 'submit', 'button', 'reset', 'image', 'range', 'color',
  'date', 'datetime-local', 'month', 'week', 'time']);

// 這個欄位的提示字要不要翻。meta：{ tag, type（屬性）, typeProp（.type）, name, id, placeholder, ariaLabel, autocomplete }。
// 只收 <input>／<textarea>、提示字不是空的；密碼、隱藏欄位不收；名稱像敏感欄位（looksSensitiveName：name／id／placeholder／aria-label）
// 或 autocomplete 是密碼、信用卡、一次性驗證碼的也不收（連提示字都不送）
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

// ---- 圖示字型的連字：<i class="material-icons">search</i> 的字是圖示名稱，畫出來是一個圖示；翻掉（或換字）圖示就壞了 ----
const WEB_ICON_TEXT_MAX = 40;
const WEB_ICON_CLASS_RE = /^material-(?:icons|symbols)(?:-[a-z0-9-]+)?$/;   // material-icons、material-symbols-outlined／-rounded／-sharp…
const WEB_ICON_FAMILY_RE = /^(?:material icons|material symbols|font ?awesome|icomoon|ionicons|glyphicons|bootstrap-icons|dashicons|octicons|remixicon|themify|fontello|typicons|linearicons|simple-line-icons|swiper-icons)(?![a-z])/;

// class 裡有圖示字型的類別
function webIconClass(cls) {
  const s = String(cls == null ? '' : cls).toLowerCase();
  if (s.indexOf('material-') === -1) return false;
  return s.split(/\s+/).some((c) => WEB_ICON_CLASS_RE.test(c));
}

// 計算後的 font-family 第一個字族是已知的圖示字型（排在後面當備援的不算）
function webIconFamily(fontFamily) {
  const first = String(fontFamily == null ? '' : fontFamily).split(',')[0].trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase();
  return first !== '' && WEB_ICON_FAMILY_RE.test(first);
}

// 字的樣子可能是圖示名稱：很短、只有英數、底線、連字號與空白（量 font-family 有成本，先用這個篩；不拿它單獨當判斷）
function webIconTextShape(text) {
  const s = String(text == null ? '' : text).trim();
  return s.length > 0 && s.length <= WEB_ICON_TEXT_MAX && /^[A-Za-z0-9_\- ]+$/.test(s);
}

// 完全透明：transparent、斜線後 alpha 是 0／0%、rgba／hsla 第四個值是 0（沒有 alpha 的不算）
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

// 原文字色對譯文底色的對比低於這個值就算看不清楚
const WEB_TR_MIN_CONTRAST = 3;

// 計算後的顏色 → [r, g, b, a]；只認 rgb()／rgba()／color(srgb …)，其餘 null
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

// 計算後的顏色 → [r, g, b]（alpha 不看）；讀不懂回 null
function webColorRgb(c) {
  const v = webColorRgba(c);
  return v ? v.slice(0, 3) : null;
}

// 兩個顏色的對比比值（1–21）；任一讀不懂回 null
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

// 譯文要不要沿用原文字色：底色不知道時自己有背景就不帶；對比不夠時看沿用的字色
function shouldCopyTrColor(src, bg, inherited, ownBg) {
  if (!src || isTransparentColor(src)) return false;
  const c = bg === null ? null : webContrastRatio(src, bg);
  if (c === null) return !ownBg || isTransparentColor(inherited);
  if (c >= WEB_TR_MIN_CONTRAST) return true;
  const ci = isTransparentColor(inherited) ? null : webContrastRatio(inherited, bg);
  return !(ci !== null && ci >= WEB_TR_MIN_CONTRAST);
}

// 停止原因 → 提示鍵（null＝沒有對應的提示）
function webStopMessageKey(reason) {
  if (reason === 'outdated') return 'serverOutdated';
  if (reason === 'auth') return 'badToken';
  if (reason === 'isolation') return 'isolationFailed';
  if (reason === 'claudeLogin' || reason === 'claudeMissing') return claudeIssueKey(reason);
  if (reason === 'plamo') return 'plamoUnavailable';
  if (reason === 'google') return 'googleUnavailable';
  if (reason === 'scriptOld') return 'scriptTooOld';
  if (reason === 'unreachable' || reason === 'shutdown') return 'serverDown';
  return null;
}

// 網頁翻譯的送出：交件／取件；交件端點 404 → 同一個控制柄改走同步端點，同步也 404 → { kind: 'outdated' }。
// send(body, { urgent, onProgress })：onProgress 交給號碼牌送法（同步送法沒有部分結果）
// abort() 後立刻以 { kind: 'abort' } reject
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
      // onProgress（翻好一段先顯示）只有號碼牌送法有；被作廢（dead）之後不再往上交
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
        dead = true;   // 先作廢再 abort：底層 abort 可能同步回呼
        rejectNow({ kind: 'abort' });
        try { if (inner && typeof inner.abort === 'function') inner.abort(); } catch (_) { /* 忽略 */ }
      },
      promote: () => {
        if (dead) return;
        try { if (inner && typeof inner.promote === 'function') inner.promote(); } catch (_) { /* 忽略 */ }
      },
    };
  }

  return { send };
}

// ---- 連續翻譯清單 web.activeSites（設計第 8 節）：origin 完整比對，兩個期限都還沒到才有效；不改傳入的值 ----

const WEB_ORIGIN_RE = /^https?:\/\/[^\s/?#@\\]+$/;

function isWebOrigin(o) {
  return typeof o === 'string' && o.length <= 300 && WEB_ORIGIN_RE.test(o);
}

// GM 儲存的原值 → 物件（字串就當 JSON 解析）；不是物件回 null
function storedObjectOf(raw) {
  const v = typeof raw === 'string' ? (raw === '' ? null : parseJsonSafe(raw)) : raw;
  return isObj(v) ? v : null;
}

// 超過 50 筆時留 until 最晚的（最近有在翻的）
function capActiveSites(entries) {
  const kept = entries.length > WEB_ACTIVE_MAX
    ? entries.slice().sort((a, b) => b[1].until - a[1].until).slice(0, WEB_ACTIVE_MAX)
    : entries;
  const out = {};
  for (const [k, v] of kept) out[k] = v;
  return out;
}

// 讀清單：origin 不合法、欄位不是有限數字的筆略過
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

// 清掉過期的筆
function activeSitesPrune(raw, now) {
  const sites = parseActiveSites(raw);
  if (typeof now !== 'number' || !Number.isFinite(now)) return sites;
  const out = {};
  for (const k of Object.keys(sites)) if (activeEntryValid(sites[k], now)) out[k] = sites[k];
  return out;
}

// 加入／延長：還有效只延 until（hardUntil 不動）；沒有或過期 → 新的一筆（2／12 小時）。超過 50 筆丟最早的
function activeSitesAdd(raw, origin, now) {
  const sites = activeSitesPrune(raw, now);
  if (!isWebOrigin(origin) || typeof now !== 'number' || !Number.isFinite(now)) return sites;
  const old = hasOwnKey(sites, origin) ? sites[origin] : null;
  sites[origin] = old
    ? { until: now + WEB_ACTIVE_UNTIL_MS, hardUntil: old.hardUntil }
    : { until: now + WEB_ACTIVE_UNTIL_MS, hardUntil: now + WEB_ACTIVE_HARD_MS };
  return capActiveSites(Object.entries(sites));
}

// 移除（使用者親手還原原文時）
function activeSitesRemove(raw, origin) {
  const sites = parseActiveSites(raw);
  if (typeof origin === 'string' && hasOwnKey(sites, origin)) delete sites[origin];
  return sites;
}

// ---- 每頁用量上限（設計第 8 節）：一頁累計送出超過 limit 字元就暫停；親手再點或換頁 → resume() ----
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
// 每個分頁（最上層）一個工作階段。sid 只是位址，用 postMessage 交給框架；要不要翻、怎麼顯示一律看 GM 儲存的紀錄
// （只有腳本寫得到，網頁偽造不了）。訊息只帶 sid 與框架序號，不帶通行碼、內文、網址。
// 握手雙方都要一致的常數與工具寫在 frameProto 裡（自足，原始碼會發佈成框架啟動片段），這裡解構取用同一份：
//   FRAME_SESS_PREFIX＝'webFrameSess:'（＋sid → JSON { origin, on, mode, seq, ts }，最上層寫）
//   FRAME_MAX＝一個工作階段最多幾個框架；FRAME_MIN_PX＝寬高都要有這麼大（追蹤用的 0×0、1×1 框架不啟動）
//   FRAME_STALE_MS＝ts 這麼久沒更新＝最上層不在了，框架自己還原
//   FRAME_RESIZE_MS＝框架視窗變大後等多久補打招呼（連續 resize 只打一次）
const {
  FRAME_SESS_PREFIX, FRAME_MAX, FRAME_MIN_PX, FRAME_STALE_MS, FRAME_RESIZE_MS, FRAME_SID_RE, FRAME_CAPS,
  FRAME_LARGE_RATIO, FRAME_NULL_SID,
  isFrameSid, isFrameSlot, frameSessKey, frameSizeOk, frameAreaOk, frameCapsOf, frameCapsHas, frameMsg, frameMsgOf,
  parseFrameSession, frameSessionLive, frameTopOrigin,
} = frameProto();
const FRAME_STAT_PREFIX = 'webFrameStat:';     // ＋sid＋':'＋序號 → JSON { id, st, code, used, ts }（框架寫；最上層只清）
const FRAME_INDEX_KEY = 'webFrameIdx';         // JSON [{ sid, ts }]：清舊紀錄用（沒有「列出所有鍵」的權限）
const FRAME_BUDGET_CHARS = 20000;              // 每個框架序號、每次開始翻譯累計最多送幾個字元
const FRAME_POLL_MS = 1000;                    // 框架讀紀錄的間隔（只有跟著某個工作階段時才讀）
const FRAME_BEAT_MS = 30 * 1000;               // 最上層更新 ts 的間隔
const FRAME_LATE_MS = FRAME_STALE_MS / 2;      // 最上層兩次寫 ts 隔了這麼久＝心跳中斷過（計時器被延遲）：框架可能已經自己還原，請它們再打一次招呼
const FRAME_SID_RESEND_MS = [400, 1500, 4000];  // 交出 sid 後隔這麼久各再送一次（框架那邊讀到剛寫的紀錄可能慢一拍）
const FRAME_STAT_POLL_MS = 5000;               // 最上層看框架狀態的間隔
const FRAME_OLD_MS = 24 * 60 * 60 * 1000;      // 超過這麼久的舊紀錄：開新工作階段時順手清掉
const FRAME_INDEX_MAX = 40;
const FRAME_STATES = ['on', 'paused', 'halted', 'error', 'off'];

function frameStatKey(sid, n) { return `${FRAME_STAT_PREFIX}${sid}:${n}`; }

// ---- 同源大框架裡按 Alt+A（A126；plans/yakuru-frame-features.md「Codex 計畫審查後的修訂」2）----
// 焦點在框架裡時按鍵到不了最上層：框架用 frame-toggle 訊息轉給最上層，最上層照自己的 Alt+A 開始／還原整頁翻譯
// （框架再照既有的 sid 流程跟著翻）。訊息網頁也發得出來，所以另外要一張網頁偽造不了的憑證：
//   最上層啟動時產生 topId（只在最上層腳本的記憶體裡），有同源框架來打招呼時才寫到 <html> 的 FRAME_TOP_ATTR 給框架讀（只是識別、不是祕密；
//   沒有這個標記＝最上層是舊版或沒在聽，框架就不攔 Alt+A）。框架按下時把 { nonce, topId, frameHref } 寫到 GM 儲存的
//   FRAME_TOGGLE_PREFIX＋topId（只有腳本寫得到），再把 nonce 送給最上層。最上層核對：topId 是自己記憶體裡的、nonce 相同、
//   frameHref 是送訊息那個框架現在的網址、nonce 沒用過、憑證是重讀窗口（FRAME_TOGGLE_FRESH_MS）內寫的；通過就清掉這筆並切換。
//   過期的憑證（GM 同步比重讀窗口還慢才傳到、留在儲存裡）一律不認並清掉——不靠「收過的號碼」清單的容量擋重放。別的分頁的框架寫的 topId 不同，一律不認；
//   網頁把 <html> 的標記改成別的 id，框架就寫到別的鍵，最上層照自己記憶體裡的讀不到，也不認
const FRAME_TOGGLE_PREFIX = 'webFrameToggle:';  // ＋topId → JSON { nonce, topId, frameHref, ts }（框架寫；最上層讀、用過就清）
const FRAME_TOP_ATTR = 'data-yakuru-top';        // 最上層 <html> 上的 topId
const FRAME_TOGGLE_SEEN_MAX = 32;                // 最上層記住最近幾個收過的 nonce（重放的一律不認）
// 憑證多久內寫的才算數＝最上層等憑證的請求過期的時間點（FRAME_SID_RESEND_MS 是從收到訊息起算的時間點，最後一個就是放棄的時候；
// 不另訂時間）。「請求過期」和「憑證不再算數」是同一個時間點：請求放棄之後才傳到的憑證，配上重放的號碼也永遠不認
const FRAME_TOGGLE_FRESH_MS = Math.max(...FRAME_SID_RESEND_MS);

// 框架憑證（GM 儲存的原值）→ { nonce, topId, frameHref, ts }；格式不對（含被清成空字串、沒有 ts）回 null
function parseFrameToggle(raw) {
  const o = storedObjectOf(raw);
  if (!o || !isFrameSid(o.nonce) || !isFrameSid(o.topId) || typeof o.frameHref !== 'string' || o.frameHref === '') return null;
  if (typeof o.ts !== 'number' || !Number.isFinite(o.ts)) return null;
  return { nonce: o.nonce, topId: o.topId, frameHref: o.frameHref, ts: o.ts };
}

// 憑證現在還算不算數：寫入時間在 now 之前、FRAME_TOGGLE_FRESH_MS 以內（未來的時間也不算）
function frameToggleFresh(proof, now) {
  return !!proof && now - proof.ts >= 0 && now - proof.ts <= FRAME_TOGGLE_FRESH_MS;
}

// ---- 框架握手協定（frameProto）----
// 這個函式完全自足：函式裡不引用外面的任何名字（常數、工具都寫在裡面）。它的原始碼會連同 frameBootMain 原樣發佈成
// 「框架啟動片段」（frameBootSource；安裝版的外殼在框架裡驗過簽章後執行，見載入器的 bootFrame），所以改這裡不用重裝腳本。
// 腳本自己也用同一份（上面解構取用），不另外寫一套。測試會在乾淨環境執行它，並檢查裡面沒有直接掛事件／計時器的寫法。
//
// 協定相容（片段是各分頁共用的：新舊版的最上層與框架會互相遇到，兩個方向都要通）：
//   1. 基線＝hello／ping／sid 三種訊息與現有欄位（imtLite、v、sid、n）。單靠基線就要能完成握手；
//      任何一方都不可以「沒收到新欄位就不啟動」。
//   2. v 永遠是 1。舊版的 frameMsgOf 對 v !== 1 一律丟棄，拿 v 升號會讓舊的一方把整個握手丟掉。
//   3. 新能力一律選配，名稱放進 caps（字串陣列）。送出的每則訊息都帶自己的 caps（FRAME_CAPS）；
//      只有已經收過對方帶某項能力的訊息之後才使用那項能力（frameCapsHas），沒收過就當對方只會基線。
//      舊解析器只看 imtLite／v／sid／n，多出來的 caps 會被忽略。
function frameProto() {
  const FRAME_SESS_PREFIX = 'webFrameSess:';
  const FRAME_MAX = 6;
  const FRAME_MIN_PX = 40;
  const FRAME_STALE_MS = 2 * 60 * 1000;
  const FRAME_RESIZE_MS = 250;
  const FRAME_SID_RE = /^[0-9a-f]{32}$/;
  // 這一版會的選配能力。'caps'＝看得懂 caps 欄位本身；'toggle'＝看得懂 frame-toggle（同源大框架裡按 Alt+A 轉給最上層）。
  // 之後的新能力加在這裡
  const FRAME_CAPS = ['caps', 'toggle'];
  // 同源而且佔最上層視窗面積這麼大以上的框架（fancybox 這類詳細頁）：不必等最上層翻譯就啟動，反白、圖片、輸入框、寫作、Alt+A 都能用。
  // 一半＝使用者定的產品規則（A126，2026-12-11），不是調出來的數字
  const FRAME_LARGE_RATIO = 0.5;
  // 大框架不帶工作階段啟動時交給內層的 sid：格式合格（舊版內層照樣收），但最上層不會產生、儲存裡也不會有這筆紀錄，
  // 內層跟著它只會讀到「沒開」而待命，之後照常收最上層送來的真 sid
  const FRAME_NULL_SID = '0'.repeat(32);
  const FRAME_CAP_RE = /^[a-z0-9-]{1,24}$/;
  const FRAME_CAPS_MAX = 16;
  const ORIGIN_RE = /^https?:\/\/[^\s/?#@\\]+$/;

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function isWebOrigin(o) { return typeof o === 'string' && o.length <= 300 && ORIGIN_RE.test(o); }
  // 儲存的原值 → 物件（字串就當 JSON 解析）；不是物件回 null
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
  // 框架視窗（fw×fh）佔最上層視窗（tw×th）的面積達 FRAME_LARGE_RATIO：寬高各自先夾到最上層的大小（又窄又長的側欄不會因為很長就算大）
  function frameAreaOk(fw, fh, tw, th) {
    const v = [fw, fh, tw, th].map(Number);
    if (!v.every((x) => Number.isFinite(x) && x > 0) || !frameSizeOk(v[0], v[1])) return false;
    return Math.min(v[0], v[2]) * Math.min(v[1], v[3]) >= v[2] * v[3] * FRAME_LARGE_RATIO;
  }

  // 對方宣告的選配能力 → 乾淨的字串陣列（最多 16 項、每項 1–24 個小寫英數或連字號、不重複）；格式不對的略過
  function frameCapsOf(v) {
    const out = [];
    if (!Array.isArray(v)) return out;
    for (let i = 0; i < v.length && i < FRAME_CAPS_MAX; i++) {
      const c = v[i];
      if (typeof c === 'string' && FRAME_CAP_RE.test(c) && out.indexOf(c) === -1) out.push(c);
    }
    return out;
  }
  // 對方有沒有宣告過這項能力（list＝目前為止從對方訊息收到的 caps）
  function frameCapsHas(list, name) { return Array.isArray(list) && list.indexOf(name) !== -1; }

  // 要送的訊息：type＝'hello'（框架 → 最上層）｜'ping'（最上層 → 框架：請再打一次招呼）｜'sid'（最上層 → 框架）｜
  // 'toggle'（同源大框架 → 最上層：使用者在框架裡按了 Alt+A；第二個參數是這次的一次性號碼，憑證另外寫在 GM 儲存）
  function frameMsg(type, sid, n) {
    const m = { imtLite: `frame-${type}`, v: 1 };
    if (type === 'sid') { m.sid = sid; m.n = n; }
    if (type === 'toggle') m.nonce = sid;
    m.caps = FRAME_CAPS.slice();
    return m;
  }

  // 收到的訊息內容 → { type: 'hello' | 'ping', caps }、{ type: 'sid', sid, n, caps } 或 { type: 'toggle', nonce, caps }；不是我們的格式回 null。
  // caps 沒帶（舊版）或格式不對＝空陣列，照樣算合格的訊息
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

  // 工作階段紀錄（儲存的原值）→ { origin, on, mode, seq, ts }；格式不對回 null
  function parseFrameSession(raw) {
    const o = storedObj(raw);
    if (!o || !isWebOrigin(o.origin) || typeof o.on !== 'boolean') return null;
    if (!Number.isInteger(o.seq) || o.seq < 0 || typeof o.ts !== 'number' || !Number.isFinite(o.ts)) return null;
    return { origin: o.origin, on: o.on, mode: o.mode === 'translation' ? 'translation' : 'dual', seq: o.seq, ts: o.ts };
  }

  // 這筆紀錄現在算不算開著：on、來源就是這個框架的最上層、ts 在 2 分鐘內（比現在晚太多的也不算）
  function frameSessionLive(sess, topOrigin, now) {
    return !!sess && sess.on === true && typeof topOrigin === 'string' && topOrigin !== '' && sess.origin === topOrigin
      && now - sess.ts <= FRAME_STALE_MS && sess.ts - now <= FRAME_STALE_MS;
  }

  // 框架認定的最上層來源＝帶 sid 那則訊息的 origin；瀏覽器有 ancestorOrigins 時要和它的最後一項相同（不同回 ''）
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
    parseFrameSession, frameSessionLive, frameTopOrigin, isWebOrigin,
  };
}


// 框架狀態（GM 儲存的原值）→ { id, st, code, used, ts }；格式不對（含被清成空字串）回 null
function parseFrameStat(raw) {
  const o = storedObjectOf(raw);
  if (!o || typeof o.id !== 'string' || o.id === '' || FRAME_STATES.indexOf(o.st) === -1) return null;
  return {
    id: o.id.slice(0, 40), st: o.st, code: typeof o.code === 'string' ? o.code.slice(0, 40) : '',
    used: typeof o.used === 'number' && Number.isFinite(o.used) && o.used > 0 ? o.used : 0, ts: finiteOr(o.ts, 0),
  };
}

// 工作階段索引（GM 儲存的原值）→ { keep: [{ sid, ts }]（新的在前、最多 40 筆）, drop: [sid]（超過 1 天或擠出去的）}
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

// ---- 懸浮球位置（設計第 7 節）：存「球上緣在視窗高度的 %」，畫的時候夾在上下留邊的範圍內 ----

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

// 百分比 → 球上緣的像素（整數）
function ballTopPx(pct, viewH, ballH, margin) {
  const { h, b, m } = ballBox(viewH, ballH, margin);
  return Math.round(ballClampPx((clampBallPercent(pct) / 100) * h, h, b, m));
}

// 拖曳放開 → 要存的百分比（視窗高度不明回預設）
function ballPercentOf(topPx, viewH, ballH, margin) {
  const { h, b, m } = ballBox(viewH, ballH, margin);
  if (!(h > 0)) return BALL_DEFAULT_TOP_PERCENT;
  const top = ballClampPx(finiteOr(topPx, (BALL_DEFAULT_TOP_PERCENT / 100) * h), h, b, m);
  return clampBallPercent(Math.round((top / h) * 10000) / 100);
}

// 按下到現在的位移超過 5px 才算拖曳（剛好 5px 仍是點擊）
function isBallDrag(dx, dy) {
  return Math.hypot(finiteOr(dx, 0), finiteOr(dy, 0)) > BALL_DRAG_THRESHOLD_PX;
}

// ---- 網頁翻譯的設定與設定快照（設計第 9、10 節） ----

function boolOr(v, d) { return typeof v === 'boolean' ? v : d; }

function siteListOf(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 500) : [];
}

// 網頁翻譯可以選的模型（懸浮球面板的下拉只認這幾個；伺服器的 meta.webpageModels 決定實際能選哪些）
const WEB_MODEL_LIST = ['opus', 'sonnet', 'haiku', 'plamo', 'google'];
// 顯示名稱：Claude 三個模型三語同名（不放進 MESSAGES）；PLaMo 與 Google 照設定頁的用字
const WEB_MODEL_NAMES = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
const WEB_MODEL_KEYS = { plamo: 'webModelPlamo', google: 'webModelGoogle' };

// 回應的 engine（伺服器這次實際用的引擎，plans/yakuru-engine-hint.md；伺服器只回給這一版以後的腳本）→ 認得的五個值之一；沒有或不認得回 ''
function engineNameOf(v) {
  const e = isObj(v) ? v.engine : null;
  return typeof e === 'string' && WEB_MODEL_LIST.indexOf(e) !== -1 ? e : '';
}

// 引擎 → 提示裡的名稱：Claude（Haiku）／本機模型（PLaMo）／Google 翻譯；不認得回 ''
function engineLabel(engine, lang) {
  if (Object.prototype.hasOwnProperty.call(WEB_MODEL_NAMES, engine)) return t('engClaude', lang, { model: WEB_MODEL_NAMES[engine] });
  if (engine === 'plamo') return t('engPlamo', lang);
  if (engine === 'google') return t('webModelGoogle', lang);
  return '';
}

// meta.webpageModels → 已知值、去重；舊伺服器沒有這個鍵 → null（面板只顯示、不能切換）
function webModelsOf(meta) {
  if (!isObj(meta) || !Array.isArray(meta.webpageModels)) return null;
  const out = [];
  for (const m of meta.webpageModels) if (WEB_MODEL_LIST.indexOf(m) !== -1 && out.indexOf(m) === -1) out.push(m);
  return out;
}

// meta.webpageEngine（網頁翻譯現在實際會用的引擎：設定值，或 Claude Code 沒裝／沒登入時暫時改用的 Google）→
// { model（同一份回應裡設定的模型）, engine }；舊伺服器沒有這個鍵、值不認得 → null（腳本照設定的模型）
function webEngineSeenOf(settings, meta) {
  if (!isObj(meta) || WEB_MODEL_LIST.indexOf(meta.webpageEngine) === -1) return null;
  const wm = isObj(settings) && isObj(settings.models) ? settings.models.webpage : null;
  return { model: WEB_MODEL_LIST.indexOf(wm) !== -1 ? wm : null, engine: meta.webpageEngine };
}

// 網頁翻譯要用的設定欄位（逐欄驗證、不複製通行碼）；settingsView 的形狀不動（字幕在用），共用欄位取它的結果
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
    webpageModel: WEB_MODEL_LIST.indexOf(wm) !== -1 ? wm : null,   // 不認得、舊快照沒有 → null
    webpage: {
      scope: WEB_SCOPES.indexOf(w.scope) !== -1 ? w.scope : D.scope,
      continuous: boolOr(w.continuous, D.continuous),
      autoTranslate: boolOr(w.autoTranslate, D.autoTranslate),
      autoTranslateSites: siteListOf(w.autoTranslateSites),
      minChars: intIn(w.minChars, 1, 200, D.minChars),
      immediateChars: intIn(w.immediateChars, 0, 50000, D.immediateChars),
      translateToBottom: boolOr(w.translateToBottom, D.translateToBottom),
      // 行內重排的總開關（設定頁不顯示，只在 config.json／PUT /api/settings）：明確關著才不用；舊伺服器沒有這個鍵 → 照預設開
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

// 快照的 input 區塊：拿掉三下空白之後固定補 triggerSpaces:false——同一份快照還開著的 0.9.5 分頁也在讀，
// 少了這個鍵它會當成 true（攔第三下空白）。只在寫快照時補；這一版自己讀回時 inputBlockOf 照樣丟掉。所有分頁都換新版後可拿掉
function inputCacheBlock(settings) {
  const blk = inputBlockOf(settings);
  if (blk) blk.triggerSpaces = false;
  return blk;
}

// 由伺服器的設定回應更新設定快照時，介面語言也寫進 GM 'uiLang'：Tampermonkey 選單（含外殼的那一項）只讀它。
// 介面語言跟著預設目標語言時，在懸浮球面板改了目標語言，選單下次載入也要換（plans/yakuru-ui-lang-follow.md D3）。
// 回傳要寫的語言；回應裡沒有認得的語言、或和已存的相同 → ''（不寫）
function uiLangToStore(settings, stored) {
  const ui = settingsView(settings).uiLang;
  return ui && ui !== stored ? ui : '';
}

// 設定快照（GM 儲存的 settingsCache）：逐欄白名單重組，所以不會有通行碼。用 settingsCacheView 讀回
function settingsCacheFrom(settings) {
  const v = webSettingsView(settings);
  return {
    schema: SETTINGS_CACHE_SCHEMA,
    general: { targetLang: v.targetLang, uiLang: v.uiLang, displayMode: v.displayMode, disabledSites: v.disabledSites.slice() },
    concurrency: v.concurrency,
    models: { webpage: v.webpageModel, write: writeModelOf(settings) },   // write：寫作面板選 Google 時停用潤飾、照要點寫（舊分頁讀快照會忽略）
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
    input: inputCacheBlock(settings),   // 伺服器沒有 input 區塊 → null（讀回時當成「不知道」）
    write: writeBlockOf(settings),   // 伺服器沒有 write 區塊 → null（同上）
    image: imageBlockOf(settings),   // 同上
    live: liveBlockOf(settings),
  };
}

// 讀設定快照：沒有、壞資料、schema 不對 → 內建預設值
function settingsCacheView(raw) {
  const v = storedObjectOf(raw);
  return webSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

// 停用網站 → 完全不做；球關閉或在不顯示球的網站 → 不掛球、快捷鍵仍有效
function webSiteDecision(hostname, view) {
  const v = isObj(view) ? view : webSettingsView(null);
  if (siteDisabled(hostname, v.disabledSites)) return { active: false, showBall: false, reason: 'site-disabled' };
  const fb = isObj(v.floatingBall) ? v.floatingBall : DEFAULT_FLOATING_BALL;
  if (fb.enabled === false) return { active: true, showBall: false, reason: 'ball-off' };
  if (siteDisabled(hostname, fb.hiddenSites)) return { active: true, showBall: false, reason: 'ball-hidden' };
  return { active: true, showBall: true, reason: 'enabled' };
}

// 全域開關開著，或這個網站在 autoTranslateSites（上層網域涵蓋子網域）
function webAutoWanted(hostname, w) {
  return isObj(w) && (w.autoTranslate === true || siteDisabled(hostname, w.autoTranslateSites));
}

// ---- 懸浮球小面板（plans/imt-lite-ball-panel.md「審查後修訂」B） ----
const QUICK_SETTINGS_PATH = '/api/settings/quick';   // 面板唯一的寫設定通道
const PANEL_W_PX = 264;
const PANEL_GAP_PX = 8;

// 面板放在球的另一側、對齊中線，夾在畫面內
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

// 「這個網站總是翻譯」開關的狀態（計畫 B9）：parent＝只被上層網域涵蓋（說明直接顯示、按了不送）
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
const SELECTION_DEFAULT_TIMEOUT_SEC = 30;      // 與伺服器 timeouts.selection 的預設相同
const SELECTION_TIMEOUT_EXTRA_MS = 15000;      // 伺服器期限（含重試）之外留給排隊與隔離檢查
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

// 反白翻譯要用的設定欄位；timeoutMs＝timeouts.selection＋15 秒（快照沒有 timeouts → 預設）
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
  };
}

// 讀設定快照；舊快照沒有 selection 區塊 → 預設
function selectionCacheView(raw) {
  const v = storedObjectOf(raw);
  return selectionSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

// 能不能用：'off'｜'site-disabled'（general.disabledSites）｜'site-blocked'（selection.blockedSites）｜null
function selectionSiteReason(hostname, view) {
  const v = isObj(view) ? view : selectionSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  return null;
}

// 點圖示是明確的動作一律准；hover／direct 要設定是那一種
function selectionTriggerAllowed(mode, source) {
  if (source === 'click') return true;
  if (source === 'hover') return mode === 'hover';
  if (source === 'direct') return mode === 'direct';
  return false;
}

// 保留換行（模型照原本分行翻）、壓縮行內空白、連續空行最多留一行
function normalizeSelectionText(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// 已經是目標語言（反白專用；審查後修訂第 6 條，比例照 plans/yakuru-backlog-batch2.md B12 改成和整頁翻譯 isTargetLanguageText 相同）：
// zh-* 含漢字、不含假名諺文（langHint 是 ja* 時當日文），而且漢字不少於其他文字（拉丁詞一個算一個；相等算目標語言）；
// ja 含假名，而且假名＋漢字不少於其他文字。其他語言一律不是（單一個詞判斷不出語言）。
// 判錯往「多出圖示」的方向：英文段落夾幾個漢字要能翻；代價是 hover／direct 觸發時，中文夾很多英文術語的句子也會出圖示／直接送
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

// 要略過回原因（empty｜too-long｜url｜mention｜no-letters｜target-lang），否則 null；text 已正規化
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

// 選取起點在原始段落裡的位移 → 正規化後段落裡的位置；算不準回 -1
function selectionIndexAt(rawPara, para, sel, rawOffset) {
  if (typeof rawPara !== 'string' || !Number.isInteger(rawOffset) || rawOffset < 0 || rawOffset > rawPara.length) return -1;
  const base = normalizeWebText(rawPara.slice(0, rawOffset)).length;
  for (let i = base; i <= base + 1; i++) if (para.startsWith(sel, i)) return i;
  return -1;
}

// 所在段落 → 上下文（最多 maxChars，以選取處為中心；審查後修訂第 2 條）。rawOffset 對不上 → 不送（不可送錯段）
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

// 回應 → 只取白名單字串欄位的新物件（word 的 senses 最多 3 筆）；形狀不對回 null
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

// 結果 → { ok:true, result, cached } 或 { ok:false, key（null＝被中止）, status, code }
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
    // fallback：同步回應在結果裡、邊翻邊顯示的完成回應在結果外（selectionStreamStep 另外帶上）；有才多這個鍵
    const fb = fallbackEngineOf(r) || fallbackEngineOf(r.json);
    return fb ? { ok: true, result, cached: r.xCache === 'HIT', fallback: fb } : { ok: true, result, cached: r.xCache === 'HIT' };
  }
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (code === 'QUEUE_FULL') return fail('selBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);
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
const SEL_POLL_TIMEOUT_MS = 5000;   // 每一筆取件自己的逾時
const SEL_POLL_IDLE_MS = 150;       // 內容沒變（或取件失敗一次）時，下一筆前等一下
const SEL_POLL_MAX_FAILS = 2;       // 連續幾筆取件失敗（網路錯誤或逾時）才算失敗
const SEL_STREAM_ID_RE = /^[0-9a-f]{32}$/;

// 交件／取件的回應 → 下一步：legacy（交件 404／405＝舊伺服器）｜id｜partial（半截譯文）｜retry（網路錯誤）｜end。
// 完成的 result 走 selectionOutcome 同一套驗證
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

// 圖示／浮層位置：放 rect 下方，放不下而上面放得下就放上面，最後夾在可視範圍內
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
const INPUT_SHORTCUTS = Object.freeze(['Alt+I', 'Alt+K', 'Alt+U', 'Alt+Shift+I', 'Ctrl+Shift+I', 'off']);   // 與 config.js 相同
const INPUT_DEFAULT_TIMEOUT_SEC = 30;          // 與伺服器 timeouts.input 的預設相同
const INPUT_TIMEOUT_EXTRA_MS = 15000;          // 伺服器期限（含重試）之外留給排隊與隔離檢查（同反白翻譯）
const DEFAULT_INPUT = Object.freeze({ enabled: true, targetLang: 'en', shortcut: 'Alt+I', blockedSites: Object.freeze([]) });
// 臨時目標語言代碼（不分大小寫；不收中文名稱）
const INPUT_LANG_CODES = Object.freeze({
  en: 'en', ja: 'ja', jp: 'ja', ko: 'ko', kr: 'ko',
  zh: 'zh-TW', 'zh-tw': 'zh-TW', tw: 'zh-TW', 'zh-cn': 'zh-CN', cn: 'zh-CN',
});
const INPUT_SEG_SCAN_MAX = INPUT_MAX_CHARS + 16;   // 要處理的那一段（去頭尾空白後）超過這個長度 → 直接 too-long，不往下解析
// 敏感欄位的名稱字樣（name／id／placeholder／aria-label 的前 100 字、轉小寫後含其中之一就不碰）；'pin' 另外要求是完整的字
const INPUT_SENSITIVE_WORDS = Object.freeze(['pass', 'pwd', '密碼', '密码', 'パスワード', '暗証', 'otp', '2fa', 'secret', 'token', 'cvv', 'cvc',
  'api key', 'apikey', 'api_key', 'api-key', '驗證碼', '验证码', '認証コード', '金鑰', '密钥', '信用卡', 'card number', 'cardnumber']);
const INPUT_NAME_SCAN_MAX = 100;

// 設定的 input 區塊（逐欄驗證，不合法用預設）。伺服器（或設定快照）沒有 input 區塊 → null（不補預設：要分得出「沒有這個功能」）。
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

// /api/settings 的 settings（或設定快照）→ 輸入框翻譯要用的欄位。不複製通行碼與其他欄位。
// known：有 input 區塊（false＝伺服器太舊，或快照是舊版腳本寫的／從沒寫過；這時其餘欄位是預設值，只拿來認觸發鍵）。
// timeoutMs＝timeouts.input 秒數＋15 秒（沒有或不合法時用預設 30 秒）；設定快照沒有 timeouts，一律是預設。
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
  };
}

// 讀設定快照；舊快照沒有 input 區塊 → known:false
function inputCacheView(raw) {
  const v = storedObjectOf(raw);
  return inputSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

// 能不能用：'off'｜'site-disabled'｜'site-blocked'（input.blockedSites）｜'trigger-off'｜null
function inputSiteReason(hostname, view) {
  const v = isObj(view) ? view : inputSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  if (typeof v.shortcut !== 'string' || v.shortcut === 'off') return 'trigger-off';
  return null;
}

// ---- 逐字元掃描（輸入框的值是網頁上的任意文字：一律線性時間，不用會回溯的正規表示式）----
function isInputSpace(c) { return c === ' ' || c === '\t' || c === '\u3000'; }          // 半形空白、Tab、全形空白
function isInputSpaceNl(c) { return isInputSpace(c) || c === '\r' || c === '\n'; }      // 再加換行（規則 B 代碼後面）
function isAsciiLetter(c) { const x = String(c).charCodeAt(0); return (x >= 65 && x <= 90) || (x >= 97 && x <= 122); }
function isWhiteChar(c) { return c !== '' && /\s/.test(c); }

// 去掉尾端空白（逐字元往前數：/…+$/ 遇到中間很長的空白串是平方時間）
function stripInputTrail(s) {
  let e = s.length;
  while (e > 0 && isInputSpace(s.charAt(e - 1))) e--;
  return e === s.length ? s : s.slice(0, e);
}

// 這個 '//' 能不能當分割符號（修訂 13）：前面是開頭或空白、後面不是 '/'、後面那一段不是「全 ASCII 且含 .」（沒寫 https: 的網址）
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

// 語言代碼的樣子：xx 或 xx-xx（ASCII 字母）
function isLangCodeShape(code) {
  if (code.length !== 2 && code.length !== 5) return false;
  if (!isAsciiLetter(code.charAt(0)) || !isAsciiLetter(code.charAt(1))) return false;
  return code.length === 2 || (code.charAt(2) === '-' && isAsciiLetter(code.charAt(3)) && isAsciiLetter(code.charAt(4)));
}

function inputLangOf(code) {
  const k = String(code || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(INPUT_LANG_CODES, k) ? INPUT_LANG_CODES[k] : null;
}

// 規則 A「文字 /ja」：最後一個 '/' 後整段是白名單代碼、前面是空白且還有字
function inputLangTail(seg) {
  const k = seg.lastIndexOf('/');
  if (k < 2) return null;
  const code = seg.slice(k + 1);
  if (!isLangCodeShape(code) || !isInputSpace(seg.charAt(k - 1))) return null;
  const lang = inputLangOf(code);
  return lang ? { lang, text: seg.slice(0, k - 1) } : null;
}

// 規則 B「/ja 文字」：開頭是 '/' 加白名單代碼、接一個空白、後面還有字
function inputLangHead(seg) {
  let i = 0;
  while (i < seg.length && isWhiteChar(seg.charAt(i))) i++;
  if (seg.charAt(i) !== '/') return null;
  const t = seg.slice(i + 1, i + 8);
  let n = 0;
  if (isLangCodeShape(t.slice(0, 5)) && isInputSpaceNl(t.charAt(5))) n = 5;
  else if (isLangCodeShape(t.slice(0, 2)) && isInputSpaceNl(t.charAt(2))) n = 2;
  if (!n) return null;
  const rest = seg.slice(i + 1 + n);   // 第一個字是空白；後面至少還要有一個字
  if (rest.length < 2) return null;
  const lang = inputLangOf(t.slice(0, n));
  return lang ? { lang, text: rest } : null;
}

// 輸入框的值 → 要送的文字與寫回範圍：最後一個合格的 '//' 之後才翻；「文字 /ja」「/ja 文字」指定這一次的語言。
// 在 keydown 裡跑，全程線性。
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

// 快捷鍵比對看 code（不受鍵盤配置與 macOS Option 死鍵影響）加四個修飾鍵完全相同（AltGr 不算 Alt）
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

// 名稱像敏感欄位：只看前 100 字；'pin' 前後不能是英文字母（pinyin、shipping 不算）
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

// 欄位能不能翻：只收原生 <input>（沒有 type、text、search）與 <textarea>，contenteditable 不收；名稱像敏感欄位、同表單有同名密碼欄也不收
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

// 伺服器回應（200 的 JSON）→ { translation, sameLang }；形狀不對回 null
function validateInputResult(json) {
  if (!isObj(json) || typeof json.sameLang !== 'boolean') return null;
  if (typeof json.translation !== 'string' || json.translation.trim() === '') return null;
  return { translation: json.translation, sameLang: json.sameLang };
}

// 結果 → { ok:true, result } 或 { ok:false, key（null＝被中止）, status, code }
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
    const fb = fallbackEngineOf(r.json);   // 暫時改用的引擎：有才多這個鍵
    return fb ? { ok: true, result, fallback: fb } : { ok: true, result };
  }
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') return fail('inpTooLong', status, code);
  if (code === 'QUEUE_FULL') return fail('inpBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);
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
const WRITE_SHORTCUTS = Object.freeze(['Alt+W', 'Alt+J', 'Alt+Shift+W', 'off']);   // 與 config.js 相同
const WRITE_ACTIONS = Object.freeze(['polish', 'compose', 'translate']);            // 與 write.js 相同
const WRITE_TARGET_LANGS = Object.freeze(['auto', ...TARGET_LANG_LIST]);           // 與 config.js 相同
const WRITE_TONES = Object.freeze(['neutral', 'formal', 'casual']);                 // 與 config.js 相同
const WRITE_DEFAULT_TIMEOUT_SEC = 60;          // 與伺服器 timeouts.write 的預設相同
const WRITE_TIMEOUT_EXTRA_MS = 15000;          // 伺服器期限（含重試）之外留給排隊與隔離檢查（同輸入框翻譯）
const DEFAULT_WRITE = Object.freeze({ enabled: true, shortcut: 'Alt+W', targetLang: 'auto', tone: 'neutral', blockedSites: Object.freeze([]) });

// 設定的 write 區塊；伺服器或快照沒有 → null（分得出「沒有這個功能」）。思考開關只有伺服器用，不進快照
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

// models.write（寫作輔助的引擎）：Claude 模型名或 'google'；沒有或不認得回 ''（面板照 Claude 的樣子）
const writeModelOf = (settings) => {
  const m = isObj(settings) && isObj(settings.models) ? settings.models.write : '';
  return typeof m === 'string' && /^[a-z0-9-]{1,32}$/.test(m) ? m : '';
};

// 寫作面板要用的設定欄位。known:false（舊伺服器或舊快照）時其餘是預設值，只拿來認快速鍵；timeoutMs＝timeouts.write＋15 秒；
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

// 讀設定快照；舊快照沒有 write 區塊 → known:false
function writeCacheView(raw) {
  const v = storedObjectOf(raw);
  return writeSettingsView(v && v.schema === SETTINGS_CACHE_SCHEMA ? v : null);
}

// 能不能叫出面板：'off'｜'site-disabled'｜'site-blocked'（write.blockedSites）｜'trigger-off'｜null
function writeSiteReason(hostname, view) {
  const v = isObj(view) ? view : writeSettingsView(null);
  if (v.enabled === false) return 'off';
  if (siteDisabled(hostname, v.disabledSites)) return 'site-disabled';
  if (siteDisabled(hostname, v.blockedSites)) return 'site-blocked';
  if (typeof v.shortcut !== 'string' || v.shortcut === 'off') return 'trigger-off';
  return null;
}

// 快速鍵比對看 code 加四個修飾鍵完全相同（同輸入框翻譯）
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

// 參考內容超過上限 → 只留前面（不切在代理對中間）。回 { text, trimmed }
function trimWriteReference(s, maxChars) {
  const str = typeof s === 'string' ? s : '';
  const max = Number.isInteger(maxChars) && maxChars > 0 ? maxChars : WRITE_REFERENCE_MAX_CHARS;
  if (str.length <= max) return { text: str, trimmed: false };
  let end = max;
  const c = str.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return { text: str.slice(0, end), trimmed: true };
}

// 伺服器回應（200 的 JSON）→ { text }；形狀不對回 null
function validateWriteResult(json) {
  if (!isObj(json) || typeof json.text !== 'string' || json.text.trim() === '') return null;
  return { text: json.text };
}

// 結果 → { ok:true, result } 或 { ok:false, key, status, code }。FEATURE_DISABLED 也是 403：要先於通行碼判斷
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
  // 選了 Google 翻譯時按了潤飾或照要點寫（面板沒拿到最新設定時才會送出去）
  if (code === 'WRITE_ACTION_NEEDS_CLAUDE') return fail('wrtGoogleOnlyTranslate', status, code);
  if (code === 'SCRIPT_TOO_OLD') return fail('scriptTooOld', status, code);
  if (status === 401 || status === 403) return fail('badToken', status, code);
  if (status === 404) return fail('serverOutdated', status, code);
  if (status === 413 || code === 'PAYLOAD_TOO_LARGE') return fail('wrtTooLong', status, code);
  if (code === 'QUEUE_FULL') return fail('wrtBusy', status, code);
  if (code === 'ISOLATION_CHECK_FAILED') return fail('isolationFailed', status, code);
  if (claudeIssueKey(code)) return fail(claudeIssueKey(code), status, code);   // 寫作輔助沒有替代引擎
  if (googleIssueKey(code)) return fail(googleIssueKey(code), status, code);
  if (code === 'SHUTTING_DOWN') return fail('serverDown', status, code);
  if (status === 504 || code === 'TIMEOUT') return fail('wrtTimeout', status, code);
  return fail('wrtFailed', status, code);
}

// ---- 圖片翻譯（純邏輯；plans/imt-lite-m7-image.md 第 2 批與審查後修訂）----

const IMAGE_SUBMIT_PATH = '/translate/image/submit';
const IMAGE_POLL_PATH = '/translate/image/poll';

// 設定的 image 區塊（腳本只用開關、最小尺寸與翻頁後自動翻譯）；沒有 → null。
// follow：只有明寫 false 才關（舊伺服器沒有這個鍵＝開；plans/yakuru-page-follow.md D）
function imageBlockOf(settings) {
  const x = isObj(settings) && isObj(settings.image) ? settings.image : null;
  return x && { enabled: boolOr(x.enabled, true), minSize: intIn(x.minSize, 32, 1000, 100), follow: x.follow !== false };
}

// known:false（舊伺服器或舊快照）→ 預設值，按下去讀到的為準；timeoutMs＝timeouts.image＋30 秒（下載與排隊）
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

// X：只有 pbs.twimg.com/media/ 且 name 是 small／medium 才換成 large（修訂 4、12）
function imageRequestUrl(url) {
  const s = String(url || '');
  return /^https:\/\/pbs\.twimg\.com\/media\/[^?#]+\?[^#]*$/.test(s) ? s.replace(/([?&]name=)(?:small|medium)(?=&|$)/, '$1large') : s;
}

// background-image 是不是同一張圖（比網址最後一段，至少 4 個字元）
function sameImageFile(bg, url) {
  const name = String(url || '').split(/[?#]/)[0].split('/').pop();
  return typeof bg === 'string' && name.length >= 4 && bg.indexOf(name) !== -1;
}

const IMAGE_RENDERED_MAX = 12 * 1024 * 1024;   // 譯圖 base64 上限（同伺服器）
const IMAGE_MAX_BLOCKS = 200;                  // 一張圖最多幾塊（同伺服器 image.js 的 MAX_BLOCKS；交件時宣告，舊腳本是 80）

// 伺服器的 result → { width, height, blocks:[{ box, dir, dst }], rendered:{ mediaType, base64 } | null, partial?: true }；
// 任何一塊不對、譯圖格式不對就整份不收（null）。rendered 是 null＝沒有文字或舊伺服器（沒有譯圖），由呼叫端分辨。
// partial：字太多、有些塊沒翻（伺服器照常給譯圖）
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
  return out;
}

// 換圖時 srcset 的密度描述：檔案寬（伺服器回的）÷ 圖的 naturalWidth（瀏覽器已依原本的密度換算過），
// 接近 1 回 1（不用 srcset），其餘取到小數 3 位——換成譯圖後顯示大小不變
function imageDensity(fileW, naturalW) {
  const d = finiteOr(fileW, 0) / finiteOr(naturalW, 0);
  return d > 0 && Number.isFinite(d) && Math.abs(d - 1) >= 0.01 ? Math.round(d * 1000) / 1000 : 1;
}

// CSS 的 url("…")（跳脫 \ 與 " 與換行）
function cssUrlOf(u) {
  return `url("${String(u).replace(/[\\"]/g, '\\$&').replace(/[\n\r\f]/g, '')}")`;
}

// ---- 換圖被擋時的 canvas 疊層（plans/yakuru-image-canvas-fallback.md）----

// 縮放倍率：正的有限數才算，其餘當 1
function scaleOr(k) {
  const v = finiteOr(k, 1);
  return v > 0 ? v : 1;
}

// 圖的 content-box：外框扣掉 border 與 padding（計算後的樣式都是 px；讀不到當 0）→ { left, top, right, bottom }。
// kx／ky：transform 的縮放倍率（畫面上的大小 ÷ 版面上的大小）——計算後的 padding／border 是縮放前的值，要乘倍率再扣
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

// object-position 的一軸 → { pct, px }（位移＝pct% × 剩餘空間＋px）；認百分比、px、關鍵字與 calc(P% ± Lpx) 這類一次式；認不得回 null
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

// object-position → [x 軸, y 軸]（各是 { pct, px }）；一個值時另一軸置中；寫反了（top left）照關鍵字對調；認不得整個退回置中
function parseObjectPos(pos) {
  return objectPosAxes(pos) || [{ pct: 50, px: 0 }, { pct: 50, px: 0 }];
}

// parseObjectPos 的解析本體：認不得（三、四個值、不認得的單位）回 null。背景圖候選用它判斷「位置算得出來」（不猜位置）
function objectPosAxes(pos) {
  const toks = String(pos || '').trim().match(/calc\([^)]*\)|[^\s]+/g) || [];
  if (!toks.length || toks.length > 2) return null;
  let [a, b] = toks.length === 1 ? (/^(top|bottom)$/.test(toks[0]) ? ['center', toks[0]] : [toks[0], 'center']) : toks;
  if (/^(top|bottom)$/.test(a) || /^(left|right)$/.test(b)) [a, b] = [b, a];
  const x = /^(top|bottom)$/.test(a) ? null : objectPosAxis(a);
  const y = /^(left|right)$/.test(b) ? null : objectPosAxis(b);
  return x && y ? [x, y] : null;
}

// 譯圖在 canvas 上怎麼畫：content 是圖的 content-box、clip 是裁切後的可見框（都是 { left, top, right, bottom }）、natW／natH 是圖的
// 原始大小（CSS 像素）、fit／pos 是 object-fit／object-position、kx／ky 是 transform 的縮放倍率（原始大小與 object-position 的 px
// 都是縮放前的值，乘倍率換成畫面上的；沒給當 1）。canvas 只蓋「content ∩ 裁切 ∩ 視窗 ∩ 畫出來的圖」；
// 回 { left, top, width, height（canvas 的位置）, dx, dy, dw, dh（譯圖相對 canvas 左上角畫在哪）}，看不到回 null
function imageCanvasLayout(content, clip, viewW, viewH, natW, natH, fit, pos, kx, ky) {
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
  SCRIPT_TOO_OLD: 'scriptTooOld',
  // Claude Code 沒登入／沒裝：圖片翻譯沒有替代引擎
  CLAUDE_NOT_LOGGED_IN: 'claudeNotLoggedIn', CLAUDE_NOT_FOUND: 'claudeMissing',
});

// 傳輸層的錯誤 → 提示鍵（null＝被中止）。FEATURE_DISABLED 也是 403，要先於通行碼判斷
function imageOutcome(err) {
  const e = isObj(err) ? err : {};
  if (e.kind === 'abort') return null;
  if (e.kind !== 'http') return e.kind === 'unsupported' ? 'serverOutdated' : (e.kind === 'timeout' ? 'selTimeout' : 'serverDown');
  if (hasOwnKey(IMAGE_ERROR_KEYS, e.code)) return IMAGE_ERROR_KEYS[e.code];
  if (e.status === 401 || e.status === 403) return 'badToken';
  return e.status === 504 ? 'selTimeout' : 'selFailed';
}

// ---- 翻譯畫面這一頁（純邏輯；plans/yakuru-page-capture.md）：漫畫閱讀器的 canvas、blob: 圖、blob: 背景圖由瀏覽器讀像素，
// 重新編碼後直接交給伺服器（伺服器 meta.imageContent）----

const IMAGE_CONTENT_KEY = 'imageContent';   // GM 儲存：伺服器收不收圖片內容（'1'／'0'；沒有＝還沒讀過設定，先當收）
const PAGE_GRID = 5;                 // 挑元素的格點：視窗切 5×5、取每格中心（兩頁並排、上下兩張都至少中好幾點）
const PAGE_MIN_VIEW = 0.1;           // 候選在視窗裡看得到的面積至少要視窗的 10%（排除角落的小圖、廣告、縮圖列）
const PAGE_MAX_ITEMS = 4;            // 一次最多翻 4 張（並排兩頁＋上下各露一部分；伺服器同時最多 8 筆圖片工作）
const PAGE_SIG_MS = 500;             // canvas 有疊層或請求進行中時多久取樣一次（翻頁後半秒內拿掉譯圖；32×32 一秒兩次的成本可以忽略）
const PAGE_SIG_SIDE = 32;            // 來源簽章：整張縮成 32×32 的灰階
// 兩份簽章的平均灰階差（0–255）超過這個值才算換頁。同一張重畫只差縮放取樣與 GPU 的誤差（個位數以下）；
// 換成另一頁的漫畫整體的黑白分布不同、差得遠多於此（估計值，Edge 驗收時看實際翻頁的反應）
const PAGE_SIG_TOL = 8;
// 平均差看不出局部大改（一個對話框、一格分鏡換了：30 格由白變黑平均只差 7.5）：另外數「差很大的格子」。
// 一格差超過 PAGE_SIG_CELL_TOL（灰階的四分之一）才算差很大——同一張重畫的誤差是個位數，碰不到；
// 這種格子達到 PAGE_SIG_CELLS 個（1024 格的約 1.5%，約一個 4×4 格的方塊＝畫面寬高各八分之一）就算換頁——
// 頁碼、載入圈這類小元件在 32×32 裡只佔一兩格，不會誤判
const PAGE_SIG_CELL_TOL = 64;
const PAGE_SIG_CELLS = 16;
const PAGE_FLAT_TOL = 4;             // 32×32 灰階的最大減最小不超過這個值＝一片同色（還沒畫、畫完即清的 WebGL、空白頁）
const PAGE_MAX_SIDE = 4096;          // 送出前縮到伺服器 render 收得下的範圍：同 image-render.js 的 MAX_RENDER_SIDE
const PAGE_MAX_PIXELS = 12000000;    // 同 image-render.js 的 MAX_RENDER_PIXELS
const PAGE_MAX_BYTES = 3.5 * 1024 * 1024;   // 編碼後的上限：同伺服器圖片的下載上限（DEFAULT_MAX_BYTES，3.5 MB）
const PAGE_JPEG_QUALITY = Object.freeze([0.92, 0.8]);   // 先 0.92；超過上限降到 0.8 再試一次；仍超過＝圖片太大

function isBlobImageUrl(url) {
  return typeof url === 'string' && url.length <= 4096 && /^blob:https?:\/\/[^/?#]/i.test(url);
}

// 元素的背景圖能不能當成一張頁面：只有一層 blob: 圖、no-repeat、scroll、大小是 contain／cover／100% 100%、四邊 padding 與
// border 都是 0（背景的定位區、繪製區、內容區是同一個方框，background-origin／clip 取哪個值都一樣）、
// background-position 是 object-position 解得出來的寫法（譯圖疊層用同一個解析擺位置；三、四個值的寫法不收）。
// 回 { url, fit（對應成 object-fit）, pos（background-position，當 object-position 用）}；任何一條不符回 null（不猜位置）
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

// getImageData 的 RGBA → 灰階（疊在白底上：全透明＝白）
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

// 兩份簽章的平均灰階差；長度不同或缺一份＝Infinity（當成不同）
function pageSigDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

// 換頁了沒：平均差超過 PAGE_SIG_TOL，或差很大的格子達到 PAGE_SIG_CELLS 個；長度不同或缺一份＝換了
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

// 送出前的尺寸：單邊 ≤ PAGE_MAX_SIDE、總像素 ≤ PAGE_MAX_PIXELS，等比例縮、不放大；尺寸不明回 null
function pageScaleDims(w, h) {
  const W = finiteOr(w, 0);
  const H = finiteOr(h, 0);
  if (!(W > 0 && H > 0)) return null;
  const k = Math.min(1, PAGE_MAX_SIDE / W, PAGE_MAX_SIDE / H, Math.sqrt(PAGE_MAX_PIXELS / (W * H)));
  return { w: Math.max(1, Math.floor(W * k)), h: Math.max(1, Math.floor(H * k)) };
}

// 方框在視窗裡看得到的面積
// 計算樣式（定位以外）讓元素成為 absolute／fixed 後代的包含塊：transform、filter、contain 含 paint／layout／strict／content（以上原有），
// 以及 perspective、backdrop-filter、translate／rotate／scale 不是 none、
// will-change 含 transform／perspective／filter／backdrop-filter／translate／rotate／scale（CSS 規格；沒給的屬性當成預設值）。
// container-type 不建立 absolute／fixed 的包含塊（Edge 實測：inline-size、size 都不裁 absolute 的子元素）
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

// 視窗切 PAGE_GRID×PAGE_GRID，回每格中心（由左上往右下）
function pageGridPoints(vw, vh) {
  const out = [];
  for (let j = 0; j < PAGE_GRID; j++) for (let i = 0; i < PAGE_GRID; i++) out.push({ x: (vw * (i + 0.5)) / PAGE_GRID, y: (vh * (j + 0.5)) / PAGE_GRID });
  return out;
}

// 候選（{ rect, view?, … }）→ 寬高（rect）都到最小尺寸、看得到的面積至少視窗的 PAGE_MIN_VIEW；照看得到的面積由大到小取前 limit 個（各帶 area）。
// 看得到的面積：有 view（祖先 overflow 裁切後的可見框）就用它，沒有用 rect；都再和視窗相交
function pagePick(cands, vw, vh, minSize, limit = PAGE_MAX_ITEMS) {
  const min = PAGE_MIN_VIEW * vw * vh;
  return cands.map((c) => Object.assign({}, c, { area: pageVisibleArea(c.view || c.rect, vw, vh) }))
    .filter((c) => c.rect.width >= minSize && c.rect.height >= minSize && c.area > 0 && c.area >= min)
    .sort((a, b) => b.area - a.area)
    .slice(0, limit);
}

// ---- 跟讀（plans/yakuru-page-follow.md）：按一次 Alt+P 之後，畫面上的圖一換、新的一頁穩定了就自動翻 ----
const FOLLOW_MISS_MAX = 20;          // 連續幾次取樣都沒有候選（20 × 500 ms＝10 秒）之後放慢取樣
const FOLLOW_IDLE_MS = 2000;         // 放慢之後的取樣間隔；一有候選就回到 PAGE_SIG_MS
const FOLLOW_HOLD_MS = 3000;         // 分享分頁：使用者動了之後疊層藏著等換頁，畫面一直和原頁相同滿這麼久才顯示回來
const FOLLOW_PEEKS = Object.freeze([2000, 5000, 10000]);   // 顯示回來之後第幾毫秒各補看一次（網站晚一點才換頁）
// 閱讀區空出來（看得到的 anchors 蓋不到它的一半：翻好的頁被拿走、換成新元素）時，新的候選至少要有這個比例落在閱讀區裡、
// 而且至少蓋住閱讀區的這個比例，才算這一輪的（單頁封面 → 跨頁：兩張各約一半；只沾到邊的廣告兩個比例都很小）
const FOLLOW_FILL = 0.25;
// 跨頁的另一半（單頁開始、之後翻到跨頁，另一半落在閱讀區外）：和屬於這一輪的頁「並排的同款」才算——看得到的寬、高、上緣
// 各差 FOLLOW_PAIR_PX 或 FOLLOW_PAIR_TOL（比例）取大者以內，左右相對的兩條邊（縫隙或重疊）差寬的 FOLLOW_PAIR_GAP 以內
const FOLLOW_PAIR_PX = 2;
const FOLLOW_PAIR_TOL = 0.01;
const FOLLOW_PAIR_GAP = 0.02;
// 閱讀區已經有那一頁的這個倍數寬（已經是跨頁）→ 不再配對（並排三張以上的同款圖不會一張接一張併進來）
const FOLLOW_PAIR_SPAN = 1.5;

// 方框（{ left, top, right, bottom }）的外接聯集；沒有任何非空的方框回 null
function followUnion(boxes) {
  let out = null;
  for (const b of boxes || []) {
    if (!b || !(b.right > b.left && b.bottom > b.top)) continue;
    out = out ? { left: Math.min(out.left, b.left), top: Math.min(out.top, b.top), right: Math.max(out.right, b.right), bottom: Math.max(out.bottom, b.bottom) }
      : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }
  return out;
}

// box 有多少比例（0–1）落在 range 裡；box 是空的或沒有 range 回 0
function followShare(box, range) {
  if (!box || !range) return 0;
  const a = (box.right - box.left) * (box.bottom - box.top);
  if (!(a > 0)) return 0;
  const w = Math.min(box.right, range.right) - Math.max(box.left, range.left);
  const h = Math.min(box.bottom, range.bottom) - Math.max(box.top, range.top);
  return w > 0 && h > 0 ? (w * h) / a : 0;
}

// 兩個方框是左右並排的同一款（跨頁的兩半）：寬、高相同、上緣對齊（各差 FOLLOW_PAIR_PX 或 FOLLOW_PAIR_TOL 取大者以內），
// 左右緊鄰（a 的右緣對 b 的左緣、或 b 的右緣對 a 的左緣，差寬的 FOLLOW_PAIR_GAP 以內：縫隙、重疊都只容許這麼多）。上下相疊不算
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

// 位元組 → base64（分段轉字串，避免一次展開太多參數）
function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// 「翻譯畫面這一頁」的快速鍵：Alt+P（固定，不做成設定；Mac 的 Option+P 字元會變，看 code）
function pageKeyMatch(e) {
  return !!e && e.altKey === true && !e.ctrlKey && !e.metaKey && !e.shiftKey
    && (e.code === 'KeyP' || String(e.key || '').toLowerCase() === 'p');
}

// ---- 讀不到畫面的閱讀器改請瀏覽器分享這個分頁（純邏輯；plans/yakuru-tab-capture.md）：被跨來源圖污染的 canvas 讀不到像素，
// 改向瀏覽器要這個分頁的畫面（getDisplayMedia，使用者親手按允許），照候選的方框裁出來交件 ----

// 「整張都看得到」：可見框（裁切 ∩ 視窗）和元素方框各邊最多差這麼多 px（小數像素的捨入與 1 px 的邊線不算看不到；
// 擷取到的是螢幕上看得到的部分，整張都在畫面裡才能一對一蓋回去）。方框大小變了沒（換頁的訊號之一）也用同一個容許
const TAB_FULL_TOL = 2;
// 校準標記的邊長（CSS px）：視窗四角各一個；縮成分頁畫面後中心仍有整塊同色可讀（色度取樣以 2×2 為單位），又小到不擋內容
const TAB_MARK_PX = 8;
// 讀回的標記顏色每個色頻最多差多少：分頁畫面經過 RGB→YUV→RGB 的轉換，誤差約十幾；標記一律是飽和色（最大與最小色頻差至少
// TAB_MARK_SPREAD），灰階的漫畫頁不可能同時落在三個色頻的容許內，四個角同時誤中的機率可以忽略
const TAB_MARK_TOL = 40;
const TAB_MARK_SPREAD = 120;
// 等版面穩定最多幾格動畫幀（約半秒）：開始分享後瀏覽器多一條「正在分享」的列，一兩格就推完；頁面有動畫時不無限等，照當下的方框做
const TAB_SETTLE_FRAMES = 30;
// 等一格新的分頁畫面最多多久（用動畫幀比時間）：分頁畫面一般每秒 30 格，畫面不動時瀏覽器少送，但標記一出現或拿掉就會送新的一格
const TAB_FRAME_MS = 1000;
// 影片畫面兩軸的倍率最多差多少（2%）：分享的是這個分頁時，影片寬高÷視窗寬高兩軸相同（只有捨入誤差，遠小於此）
const TAB_RATIO_TOL = 0.02;
// 只用實測過的參數，加上瀏覽器不認得就會略過的字典成員（不帶 cursor 限制；失敗不換參數重試）
const TAB_ASK_OPTIONS = Object.freeze({ video: Object.freeze({ displaySurface: 'browser' }), audio: false, preferCurrentTab: true,
  selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude' });
// 單獨按下時不算「使用者動了」的修飾鍵
const TAB_MOD_KEYS = Object.freeze(['Alt', 'AltGraph', 'Control', 'Shift', 'Meta', 'OS', 'Fn', 'CapsLock']);

// 候選整張都看得到：box＝元素方框、clip＝可見框（clipBoxOf，還沒和視窗相交）
function tabFullyVisible(box, clip, vw, vh) {
  if (!box || !clip) return false;
  const v = [Math.max(clip.left, 0), Math.max(clip.top, 0), Math.min(clip.right, finiteOr(vw, 0)), Math.min(clip.bottom, finiteOr(vh, 0))];
  const b = [box.left, box.top, box.right, box.bottom];
  if (!(v[2] > v[0] && v[3] > v[1])) return false;
  return b.every((x, i) => Number.isFinite(x) && Math.abs(v[i] - x) <= TAB_FULL_TOL);
}

// 影片畫面 → 視窗的倍率 { sx, sy }：尺寸不明或兩軸差超過 TAB_RATIO_TOL（不是這個分頁、或畫面還沒跟上版面）回 null
function tabScale(videoW, videoH, viewW, viewH) {
  const [w, h, vw, vh] = [finiteOr(videoW, 0), finiteOr(videoH, 0), finiteOr(viewW, 0), finiteOr(viewH, 0)];
  if (!(w > 0 && h > 0 && vw > 0 && vh > 0)) return null;
  const sx = w / vw;
  const sy = h / vh;
  return Math.abs(sx - sy) / Math.max(sx, sy) <= TAB_RATIO_TOL ? { sx, sy } : null;
}

// CSS 方框（視窗座標）→ 影片畫面上的裁切區 { x, y, w, h }（整數像素、限在畫面內）；空的回 null。
// origin：影片畫面左上角在視窗裡的位置（只拍閱讀器容器時是容器看得到的那塊的左上角；不給＝整個分頁，(0,0)）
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

// ---- 只拍閱讀器容器（Element Capture；plans/yakuru-tab-element-capture.md）：跟讀開著時把分享中的串流限制成只拍閱讀器容器，
// Yakuru 的疊層、按鈕、懸浮球都在容器外、拍不進去，擷取與跟讀取樣不必再藏東西、放標記 ----
const TAB_LIM_TRIES = 5;             // 一條串流最多失敗幾次（計次的理由）就不再試、整條走舊路
const TAB_ISO_READD = 3;             // 一段限制裡網站拿掉 isolation（或堆疊環境消失）最多補寫幾次，再一次就退回
const TAB_PING_MS = 100;             // 製造重畫之後這麼久沒拍到新的一格（或那一格不合用）就換色再 ping 一次
const TAB_MOVE_MAX = 3 * FOLLOW_HOLD_MS;   // 版面連續在動超過這麼久就退回（這個頁面的版面不會停下來）
const TAB_PART_MIN = 0.4;            // 元素看得到的部分至少佔方框這個比例才算「看得到」（看得到卻不在容器裡＝選錯容器）
// 單一格動畫幀和上一格隔超過這麼久＝頁面這段時間沒在畫（分頁切到背景、視窗最小化、鎖定螢幕）：限制的等待與看門狗都不算這一格、
// 從這一格重新起算（不因此退回、計次或停分享）。看得見的頁面動畫幀至少每秒 2 格
const TAB_STALL_MS = 500;
const TAB_REF_KEEP = 4;              // 最多留幾張 tab 紀錄的基準圖（只露出一部分時比「基準圖的同一截」用；一個見開 2 張，留一倍餘量）

// 限制後裁出來的大小：縮回建立當下的整頁倍率（k0），只縮不放——送伺服器的圖和舊路同尺寸。rw／rh＝裁切區的影片像素、k＝這一格的倍率
function tabLimDims(rw, rh, k, k0) {
  const K = finiteOr(k, 0);
  const K0 = finiteOr(k0, 0);
  const s = K > 0 && K0 > 0 ? Math.min(1, K0 / K) : 1;
  return pageScaleDims(Math.round(finiteOr(rw, 0) * s), Math.round(finiteOr(rh, 0) * s));
}

// 四個校準標記：視窗四角（左上、右上、左下、右下）各一個，回 CSS 的錨點與讀色的中心點（視窗座標）。cw／ch＝視窗內容區的寬高（不含捲軸）
function tabMarkSpots(cw, ch) {
  const half = TAB_MARK_PX / 2;
  return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([r, b]) => ({
    h: r ? 'right' : 'left', v: b ? 'bottom' : 'top', x: r ? cw - half : half, y: b ? ch - half : half,
  }));
}

// 這一次的四個標記顏色（rand：回 [0,1) 的亂數）：每個都是飽和色——一個色頻高、一個低、一個隨意，順序隨機，
// 都避開 0 與 255 附近（轉換時會被截掉）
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

// 讀回的 RGBA 是不是這個標記的顏色（每個色頻差不超過 TAB_MARK_TOL）
function tabColorMatch(rgba, color) {
  if (!rgba || !color || rgba.length < 3) return false;
  for (let i = 0; i < 3; i++) if (!(Math.abs(rgba[i] - color[i]) <= TAB_MARK_TOL)) return false;
  return true;
}

// 使用者親手的 keydown（不含單獨的修飾鍵與觸發用的 Alt+P）、pointerdown、wheel，而且事件目標不在 Yakuru 自己的宿主裡
// ＝「使用者動了」：分頁畫面擷取的譯圖看不到底下有沒有換頁，用這個代替（游標移動不算）
function tabUserAct(e) {
  if (!isObj(e) || e.isTrusted !== true) return false;
  if (e.type === 'keydown') {
    if (TAB_MOD_KEYS.includes(String(e.key || '')) || pageKeyMatch(e)) return false;
  } else if (e.type !== 'pointerdown' && e.type !== 'wheel') return false;
  for (let n = e.target, d = 0; n && d < 64; d++, n = n.parentNode || n.host || null) {
    if (typeof n.id === 'string' && /^yakuru-/.test(n.id)) return false;
  }
  return true;
}

// ---- 直播字幕（純邏輯；plans/imt-lite-m8-twitch.md 第 4 批、修訂 10–14）：不切句，只降到 16 kHz、受限增益、每 0.5 秒一塊 ----

const LIVE_START_PATH = '/translate/live/start';
const LIVE_CHUNK_PATH = '/translate/live/chunk';
const LIVE_POLL_PATH = '/translate/live/poll';
const LIVE_STOP_PATH = '/translate/live/stop';
const LIVE_SHORTCUTS = Object.freeze(['Alt+L', 'Alt+Shift+L', 'off']);   // 與 config.js 相同
const LIVE_RATE = 16000;
const LIVE_CHUNK_SAMPLES = 8000;   // 送伺服器的一塊（16 kHz 下 0.5 秒）
// 原文要不要顯示看全域「閱讀方式」（general.displayMode）；伺服器的 live.bilingual 只為相容保留、腳本不讀
// 語音字幕的外觀（字級、字色、底色）和影片字幕共用 subtitles.translation／source（A132）；伺服器的 live.fontPercent 只為舊腳本相容保留、這裡不讀
const DEFAULT_LIVE = Object.freeze({ enabled: true, displayLines: 3, shortcut: 'Alt+L' });
const TWITCH_RESERVED_RE = /^(?:directory|videos|settings|subscriptions|inventory|drops|wallet|search|downloads|jobs|turbo|moderator|popout|friends|messages|payments|prime|store|p)$/i;
const LIVE_ERROR_KEYS = Object.freeze({
  WHISPER_PYTHON_NOT_FOUND: 'livePython', WHISPER_DEPS_MISSING: 'livePython', WHISPER_MODEL_MISSING: 'livePython', WHISPER_LOAD_FAILED: 'liveLoadFail', ISOLATION_CHECK_FAILED: 'isolationFailed',
  SHUTTING_DOWN: 'serverDown', FEATURE_DISABLED: 'liveOff', SESSION_REPLACED: 'liveReplaced',
  // 快速模式（本機 PLaMo）：載入失敗、崩潰、缺檔、目標語言不支援＝停止並提示改回 Claude（伺服器不自動改用 Claude）
  PLAMO_MISSING: 'livePlamo', PLAMO_LOAD_FAILED: 'livePlamo', PLAMO_CRASHED: 'livePlamo', PLAMO_LANG_UNSUPPORTED: 'livePlamo',
  // 辨識引擎選了 Haas（使用者自己開著的 speech serve）：服務沒開、連續失敗、找不到模型＝停止並提示（伺服器不自動改用 Whisper，
  // 也不會在同一個會話裡自己重試——不列為終止的話會一直顯示「稍後自動重試」）。再開一次字幕（距上次至少 5 秒）伺服器才重試
  HAAS_UNAVAILABLE: 'liveHaas', HAAS_MODEL_MISSING: 'liveHaasModel',
  // 伺服器的腳本相容下限（426）：停止並提示重新整理／更新腳本
  SCRIPT_TOO_OLD: 'scriptTooOld',
  // Claude Code 沒登入／沒裝、本機模型又不能接手（會話開始時判斷）；會話中途 Claude 才回報沒登入也以這個錯誤碼結束會話
  CLAUDE_NOT_LOGGED_IN: 'claudeNotLoggedIn', CLAUDE_NOT_FOUND: 'claudeMissing',
  // 直播選了 Google 翻譯：連續失敗或被限流，伺服器結束會話（不改用別的引擎）＝停止並提示，不自動重開
  GOOGLE_UNAVAILABLE: 'liveGoogle', GOOGLE_RATE_LIMITED: 'liveGoogle', GOOGLE_BAD_RESPONSE: 'liveGoogle',
});

// Twitch 直播頁的頻道（小寫）；不是回 ''
function twitchChannelOf(href) {
  const m = /^https:\/\/(?:www\.|m\.)?twitch\.tv\/(\w{2,25})\/?(?:[?#]|$)/.exec(String(href || ''));
  return m && !TWITCH_RESERVED_RE.test(m[1]) ? m[1].toLowerCase() : '';
}

// Twitch 頁面的路由（plans/yakuru-twitch-vod.md 包 1）：channel＝頻道頁（id 同 twitchChannelOf）、video＝錄影 /videos/<數字>、
// clip＝精華片段 /<頻道>/clip/<slug> 或 clips.twitch.tv/<slug>（後者實際會轉址到前者；slug 保留大小寫）；其他回 null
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

// 主播放器在直播（修訂 12；以真機為準）：有直播標記、已載入、沒結束，duration 不是有限值或大到不像錄影
function twitchIsLive(o) {
  const p = isObj(o) ? o : {};
  const d = Number(p.duration);
  return p.badge === true && p.ready === true && p.ended !== true && (!Number.isFinite(d) || d > 1e6);
}

// YouTube 網址第一段的保留字（不是頻道）：/<這些>/live 不當頻道直播頁
const YT_RESERVED_RE = /^(?:feed|results|shorts|watch|live|embed|playlist|channel|c|user|account|premium|gaming|music|kids|hashtag|post|signin|logout|redirect|about|t|s|v|e|youtubei|api|upload|studio|attribution_link|source|storefront|new|ads|creators|jobs|trends|howyoutubeworks|podcasts|movies|courses|learning|sports|fashion|news)$/i;

// YouTube 直播頁（只認 www.youtube.com）→ { id }；/watch?v=、/live/<id> 的 id 是網址的；頻道直播頁（/@handle/live，
// 以及會被改寫成的 /<handle>/live、/c/<名稱>/live、/user/<名稱>/live、/channel/<id>/live）的 id 是 ''（以播放器為準）；不是回 null
function youtubeRouteOf(href) {
  const s = String(href || '');
  const m = /^https:\/\/www\.youtube\.com\/(?:watch\?(?:[^#]*&)?v=([\w-]{11})(?![\w-])|live\/([\w-]{11})(?![\w-]))/.exec(s);
  if (m) return { id: m[1] || m[2] };
  const c = /^https:\/\/www\.youtube\.com\/(?:(?:c|user|channel)\/[^/?#]+|([^/?#]+))\/live\/?(?:[?#]|$)/.exec(s);
  return c && !(c[1] && c[1][0] !== '@' && YT_RESERVED_RE.test(c[1])) ? { id: '' } : null;
}

// YouTube 會話身分＝影片 ID（m8-youtube 修訂 2）：網址有 ID 就以它為準，開始時播放器回報別支（換片途中）回 ''；
// 已綁定的會話（bound）只看網址（廣告前後播放器可能回報廣告的 ID）。@handle/live 用播放器的、再用頁面標記的；廣告中不看播放器
function youtubeIdOf(route, player, page, ad, bound) {
  const ok = (v) => (typeof v === 'string' && /^[\w-]{11}$/.test(v) ? v : '');
  const p = ad ? '' : ok(player);
  if (!route) return '';
  if (route.id) return bound || !p || p === route.id ? route.id : '';
  return p || ok(page);
}

// 影片矩形與裁切它的祖先矩形的交集（Twitch 用 aspect-ratio 撐高再由外層裁切）；空的回 null
function liveClipRect(r, clips) {
  const o = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  for (const c of clips) for (const k in o) o[k] = (k === 'left' || k === 'top' ? Math.max : Math.min)(o[k], c[k]);
  return o.right > o.left && o.bottom > o.top ? o : null;
}

// 影片矩形（視窗座標）至少有一部分在視窗（vw×vh）裡；寬高是 0、量不到都算不在（語音字幕跟著藏起來）
function liveRectVisible(r, vw, vh) {
  if (!isObj(r)) return false;
  const v = [r.left, r.top, r.right, r.bottom].map((n) => finiteOr(n, NaN));
  if (!v.every(Number.isFinite) || !(vw > 0 && vh > 0)) return false;
  const [left, top, right, bottom] = v;
  return right > left && bottom > top && right > 0 && left < vw && bottom > 0 && top < vh;
}

// page 模式：影片看得到的部分不到錨點的這個比例（面積）就把語音字幕藏起來——影片大半被捲走時字幕不再懸在頁面內容上
// （字幕拖到影片外時，只看「還有沒有一點看得到」會留在畫面上）；使用者 2026-12-12 指定的行為
const LIVE_MIN_VISIBLE_RATIO = 0.25;

// 影片看得到的部分（seen：已和裁切祖先取交集，這裡再和視窗 vw×vh 取交集）占錨點 a 面積的比例（0–1）；
// seen 不在視窗裡（同 liveRectVisible）、錨點寬高是 0、量不到都回 0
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
  // translation／source＝影片字幕分頁的外觀（settingsView 已逐欄驗證；伺服器沒有 subtitles 時是預設值＝原本的直播外觀）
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
// 擷取延遲 L：onaudioprocess 拿到的最後一個樣本，大約是影片 currentTime − L 秒的聲音（captureStream → ScriptProcessor 的管線延遲）。
//   還沒量：先用 0。量法：開一部有 YouTube 字幕的一般影片，回看已辨識的段落，比對同一句的 YouTube 字幕與我們的字幕出現時間，
//   兩者固定差多少就是 L（全部字幕一起早或晚）；量到穩定的值再改這裡。
const VOD_CAPTURE_LAG_S = 0;
const VOD_JOIN_GAP_S = 0.25;        // 「已送過」的兩段之間縫小於半塊（0.5 秒塊的一半）＝相連：那是每塊 t0 估算（currentTime 抖動）的誤差
const VOD_EDGE_S = 0.05;            // 回呼的開頭離「已送過」範圍的結尾不到「一個回呼＋這麼多」＝已經播到盡頭：不切去照時間顯示，直接接著擷取
                                    //   （暫停後原地恢復播放不會清掉字幕；重送的重疊最多約一個回呼）
const VOD_BUFFER_READY = 3;         // video.readyState 低於這個（HAVE_FUTURE_DATA）＝卡在緩衝：影片時間不走，不送音
const VOD_SELF_MARGIN_S = 0.01;     // 擷取中判斷「播進別段已送過的範圍」時，從這一段已擷取到的結尾再往後這麼多開始看（自己這一段的範圍不算）
const VOD_CUE_HOLD_S = 2;           // 照影片時間顯示時，句尾後再留這麼久（短句讀得完）
const VOD_STORE_MAX = 5000;         // 字幕庫最多幾句（約 3–4 小時的對話）；超過淘汰最早加入的，範圍同步撤回（修訂 1 的 R4）
const VOD_MIN_CHUNK_SAMPLES = 160;  // drain() 交出短塊的下限（10 ms，同伺服器的 MIN_CHUNK_BYTES）；更短的尾巴丟掉
const VOD_IDLE_WAIT_MS = 1500;      // 沒在擷取（暫停、照時間顯示、廣告、結束）時取件用長輪詢等這麼久（＝伺服器 maxPollWaitMs）
const VOD_FAST_RATE = 1.5;          // 倍速超過這個值：照常辨識，每部影片提示一次「倍速較快，辨識可能不準」（D2 a）
const VOD_NOTICE_MS = 4000;         // 一次性提示（倍速、辨識跟不上）顯示多久
const LIVE_FALLBACK_NOTICE_MS = 8000;   // 「Claude Code 無法使用、暫時用本機模型」在就緒後顯示多久（直播、一般影片共用）
// 其他網站（通用介面，plans/yakuru-asr-any-site.md）：影片在畫面上至少這麼大才算（160×90；避開 0×0 的小影片與縮圖預覽）
const LIVE_GEN_MIN_AREA = 160 * 90;
// AudioContext 開起來是 suspended、叫 resume() 之後等這麼久還是 suspended＝瀏覽器還不准這一頁出聲（不准時 resume() 的 Promise 可能一直不回）
const LIVE_WAKE_MS = 1500;
// 通用介面的一般影片：影片長度改變至少一塊聲音的長度＝換了內容（同一個 MediaSource 裡換內容不會發 emptied／loadedmetadata）；
// 差不到一塊的是播放器收尾修正，字幕時間軸差不到一塊
const LIVE_GEN_DUR_JUMP_S = LIVE_CHUNK_SAMPLES / LIVE_RATE;
const VOD_CHUNK_LOG_MAX = 2400;     // 每塊的影片時間紀錄最多留幾塊（約 20 分鐘；結果幾秒內就回來，更舊的對不回影片時間就只能丟）

// 音訊 → 每 8000 樣本一塊 { pcmBase64, gain }：區間平均降到 16 kHz（餘數留到下一次）；
// 增益＝0.9 ÷ 最近 3 秒（6 塊）峰值、最多 20 倍（播放器調小聲或靜音也抓得到）
// 一般影片：push(x, { end, rate }) 帶「這個回呼最後一個樣本的影片時間」與倍速 → 每塊多 t0（第一個樣本的影片時間）、rate、t1
// （往前依樣本數×倍速推；跨回呼的塊用前一個回呼推得的時間）。沒帶時間＝塊和以前一模一樣。
// drain()：把累積到一半的樣本（至少 VOD_MIN_CHUNK_SAMPLES）當成一塊短塊交出（收尾用），不到就丟掉、回 null；reset()：丟掉殘留與時間
function createLiveChunker(rate) {
  const R = finiteOr(rate, LIVE_RATE);
  const r = Math.max(1, R / LIVE_RATE);
  const acc = new Float32Array(LIVE_CHUNK_SAMPLES);
  const peaks = [];
  let carry = new Float32Array(0);
  let carryT = null;    // carry[0] 的影片時間（沒有時間＝null）
  let carryRate = 1;
  let n = 0;
  let t0 = null;        // 累積中的這一塊第一個樣本的影片時間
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

// span（伺服器回的這句在音訊裡的位置）＋每塊的紀錄 { [seq]: { t0, rate } } → { start, end }（影片秒數）；塊不在紀錄裡回 null
function vodSpanToMedia(span, log) {
  const a = isObj(span) && isObj(log) ? log[span.startSeq] : null;
  const b = a ? log[span.endSeq] : null;
  if (!isObj(a) || !isObj(b)) return null;
  return { start: a.t0 + (span.startMs / 1000) * a.rate, end: b.t0 + (span.endMs / 1000) * b.rate };
}

// 區間集合（排序、不重疊的 [a, b]；影片秒數）：加入時縫不大於 gap 的併成一段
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

// 照影片時間顯示：start ≤ t < end＋VOD_CUE_HOLD_S 的句子，依開始時間排序，最多 max 句（留最晚開始的）
function vodCuesAt(cues, t, max) {
  return cues.filter((c) => c.start <= t && t < c.end + VOD_CUE_HOLD_S).sort((a, b) => a.start - b.start).slice(-Math.max(1, max));
}

// 「等結果」的塊（依 seq 排序的 { seq, t0, t1, rate }）＋伺服器的 settled 位置 { seq, ms } → { chunks（還在等的）, moved（要搬到已定案的範圍）}
// （修訂 1 的 R2）：位置之前的整塊搬走；位置落在一塊中間 → 搬前半、留後半。
// 塊內毫秒一律以整塊的起點 t0 換算（t0 不改寫）；已定案到哪另記在 done（影片秒數，沒有＝t0）——伺服器在翻譯回來前會一直回
// 同一個位置，重複收到、或較舊的位置晚到都不會多定案（冪等、不倒退）。不改動輸入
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

// 字幕庫（同一部影片、同一個目標語言；頁面存活期間在記憶體）{ cues: [{ start, end, src, dst, lang, k }], done（已定案範圍）, n（加入次數）}
// 加一句：和舊句大半重疊（同一段重新辨識）→ 取代；超過 max 淘汰最早加入的，done 同步扣掉「它的起點到同一段裡下一句還留著的句子的
// 起點（沒有下一句就到那段的結尾）」（修訂 1 的 R4；被淘汰的地方之後播到會重新辨識）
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

// /poll 的回應 → { state, errorCode, cursor, items }（伺服器說這次沒有實例 → 多帶 noInstance: true）；形狀不對回 null
// 暫定字幕（plans/imt-lite-live-interim.md）：伺服器有帶整數的 interimRev（這個會話啟用了暫定）才多帶 interimRev 與 interim
// （null，或 { uttId, src, dst, lang, audioMs, whisperMs, firstSentAt }；形狀不對當 null）；項目的 uttId、firstSentAt、lastSentAt 有才帶
// 一般影片（plans/imt-lite-vod-speech.md）：項目的 span（四個非負整數；不合法只丟這個欄位，不讓整份回應作廢）、settled（{ seq, ms }）、
// flushed（非負整數）、暫定的 startSeq，合法才帶（舊伺服器、直播會話沒有這些鍵）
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
    const en = engineNameOf(it);   // 這句實際用的引擎（新版伺服器、真的翻出來的句子才有）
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
  if (idx(j.resetSeq)) out.resetSeq = j.resetSeq;   // 辨識程式重啟過：這之前送出的塊都不可靠
  return out;
}

const LIVE_INTERIM_MAX_AGE_MS = 8000;   // 暫定這麼久沒有更新（伺服器那邊卡住、沒有定稿來取代）就自己清掉
// 暫定的狀態 { rev, it（目前的暫定或 null）, at（這份內容第一次被採用的時間）, dead?（已過期的版本）} ＋這次的 /poll（livePollView）→ 下一個狀態。
// 舊伺服器（沒有 interimRev）不動；interimRev 比手上舊（亂序的舊快照）整份不採用；同一次回來的定稿編號 ≥ 暫定的編號 → 清掉；
// 內容沒變不更新 at（重複收到同一份快照不重設年齡）；maxAgeMs 沒變就清掉並記下過期的版本——之後同一個版本的快照
// （伺服器那邊還沒動，每次取件都會再回同一份）不再復活，版本變大（新的暫定或同一句更新）才再顯示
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

// 設定裡開了暫定字幕（live.interim）→ /start 才宣告支援（沒開時請求和以前逐字相同）
function liveWantsInterim(settings) {
  return isObj(settings) && isObj(settings.live) && settings.live.interim === true;
}

// 暫定只佔一列（字幕框高度不跟著跳）：太長就只留結尾（最新講的部分）、前面補 …。字寬估計：全形（中日韓、全形符號）＝1 個字寬，其他＝0.55
function liveTailFit(text, emBudget) {
  const s = [...String(text)];
  const w = (c) => (/[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(c) ? 1 : 0.55);
  let total = 0;
  for (const c of s) total += w(c);
  if (total <= emBudget) return s.join('');
  let used = 1;   // 「…」
  let i = s.length;
  while (i > 0 && used + w(s[i - 1]) <= emBudget) { used += w(s[i - 1]); i -= 1; }
  return `…${s.slice(i).join('')}`;
}

// 暫定那一列的樣式（只放在直播字幕層的 <style>，不動 Prime Video 共用的 LAYER_CSS）：半透明、斜體、固定一列
const LIVE_INTERIM_CSS = '.cue.interim{opacity:.78;}.cue.interim .line{white-space:nowrap;overflow:hidden;}.cue.interim .line>span{font-style:italic;}';
const LIVE_INTERIM_FONT_PCT = 90;   // 暫定字級＝影片字幕譯文字級的 90%（比定稿小一點，也和定稿區分）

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

// 近似重複（修訂 2；a、b 已去掉標點與空白，ra、rb 是原字串）：數字表達（阿拉伯／全形／中文數字含廿卅卌、小數點、正負號，
// 在原字串上抽；單獨一個「一」如「一直」不算，後面接量詞如「一天」「一半」才算）與否定字數都相同、較短一邊至少 4 字、
// 相似度（1 − 編輯距離／較長者）≥ 0.8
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

// 畫面上的句子：加上有譯文的新句、去掉超過 15 秒的、最多 max 句（最新在後）。
// 原文已是目標語言的略過（reason target-lang）顯示一行原文；譯文和原文去掉空白與標點後相同也只顯示一行譯文；
// 原文是 zh、目標也是中文（target）時，近似重複（liveNearSame）也只顯示一行譯文；其他略過（雜訊）不顯示
function liveLinesAfter(lines, items, max, now, target) {
  const add = [];
  for (const it of items) { const l = liveLineOf(it, target); if (l) add.push({ ...l, at: now }); }
  return lines.concat(add).filter((l) => now - l.at <= 15000).slice(-max);
}

// 一句（livePollView 的項目）→ 畫面上的一行 { src（小字原文，'' ＝不畫）, dst, lang }；不顯示（錯誤、雜訊略過、沒有譯文）回 null。
// 規則見 liveLinesAfter（一般影片的字幕庫也用同一套）
function liveLineOf(it, target) {
  if (it.error || !(it.skipped ? it.reason === 'target-lang' && it.src.trim() : it.dst.trim())) return null;
  if (it.skipped) return { src: '', dst: it.src, lang: it.lang };
  // 比對用：去掉空白與句首句尾、詞之間的標點；夾在英數之間的（2.5、1,000、let's）保留
  const bare = (s) => s.replace(/(?<![A-Za-z0-9])\p{P}+|\p{P}+(?![A-Za-z0-9])/gu, '').replace(/\s+/g, '');
  const a = bare(it.src);
  const b = bare(it.dst);
  const one = a === b || (/^zh/.test(target) && it.lang === 'zh' && liveNearSame(a, b, it.src, it.dst));
  return { src: one ? '' : it.src, dst: it.dst, lang: it.lang };
}

// 引擎提示（plans/yakuru-engine-hint.md H2）：這批要上畫面的項目裡，第一句「真的有譯文」的句子用的引擎；沒有回 ''。
// 略過的句子（語氣詞、已是目標語言）、失敗的句子、沒有譯文的句子、伺服器沒標引擎的句子（退回原文、舊伺服器）都不算
function liveEngineHintOf(items) {
  for (const it of Array.isArray(items) ? items : []) {
    if (!isObj(it) || it.error || it.skipped || typeof it.dst !== 'string' || !it.dst.trim()) continue;
    const en = engineNameOf(it);
    if (en) return en;
  }
  return '';
}

// 伺服器狀態 → { key（null＝正常出字）, fatal（停止、不自動重開）}
// noInstance：伺服器這次沒有實例、不啟動語音辨識（errorCode 仍是 WHISPER_LOAD_FAILED 等，舊伺服器不帶這個欄位）→ 專屬提示並停止
function liveStatusOf(state, code, noInstance) {
  if (state === 'ready') return { key: null, fatal: false };
  if (state !== 'error') return { key: 'liveLoading', fatal: false };
  if (noInstance === true) return { key: 'liveNoInstance', fatal: true };
  return hasOwnKey(LIVE_ERROR_KEYS, code) ? { key: LIVE_ERROR_KEYS[code], fatal: true } : { key: 'liveRetry', fatal: false };
}

// 請求結果 → null（成功）或 { key, act: retry｜restart｜stop, code }；FEATURE_DISABLED（403）先於通行碼判斷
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

// [shell-begin] 外殼範圍（共三段，都用這一對標記）：只有重裝才換得掉、新版換不掉的程式——分流、選版本、驗證、執行與隔離、
// 查新版、bootFrame、交給覆蓋版／片段的 host 介面。這裡面的程式有改，SHELL_VERSION 就要加一，並在
// test/fixtures/shell-hash.json 加一筆（測試比對標記範圍的雜湊）。frameProto／frameBootMain、查新版的間隔與逾時不算外殼。

// ---- 載入器（純邏輯）：覆蓋版＝伺服器 GET /userscript/latest 提供的同一個檔的新版。啟動時要同步驗簽
// （不能用非同步的 crypto.subtle），所以 SHA-256 是純 JS 的同步實作 ----

// 外殼自己是第幾版（交給覆蓋版與片段的 host.shell；沒有這一欄的舊外殼＝1）。2＝有 bootFrame（框架啟動片段）、host.configure；
// 3＝共用編譯函式 compileLoaderFn（YouTube 的 Trusted Types 擋 new Function 時改用具名政策＋eval）、loader-status 診斷行；
// 4＝改名 Yakuru：具名政策改叫 yakuru-loader（行為不變；改了 @namespace 本來就要重裝，所以 SHELL_NEEDED 不必跟著調高）
const SHELL_VERSION = 4;

const LOADER_MAX_CODE_BYTES = 2 * 1024 * 1024;   // 與伺服器端點的上限相同
const LOADER_SCHEMA = 1;
const HEX64_RE = /^[0-9a-f]{64}$/;
const LOADER_BAD_MAX = 8;                   // loader.bad 最多記幾個被隔離的版本
const FRAME_BOOT_MAX_BYTES = 64 * 1024;     // 框架啟動片段（loader.frameBoot）的大小上限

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

// SHA-256：Uint8Array → 32 位元組的 Uint8Array（FIPS 180-4；加法都用 |0 取 32 位元）
function sha256Bytes(bytes) {
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000));   // 位元長度的高 32 位
  dv.setUint32(total - 4, (len * 8) >>> 0);                 // 低 32 位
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

// HMAC-SHA256（RFC 2104）：金鑰與資料都是 Uint8Array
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

// 字串版：金鑰（通行碼）與資料都以 UTF-8 編碼；回 64 位小寫十六進位
function hmacSha256Hex(keyStr, dataStr) {
  const enc = new TextEncoder();
  return bytesToHex(hmacSha256Bytes(enc.encode(String(keyStr)), enc.encode(String(dataStr))));
}

// 固定長度比較（不因第一個不同的字元提早結束）
function equalHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 嚴格 x.y.z（總長 ≤ 20）→ 字串陣列（避免超過安全整數）；不合法回 null
function parseSemver(v) {
  if (typeof v !== 'string' || v.length > 20) return null;
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [m[1], m[2], m[3]] : null;
}

// a 比 b 新回 1、相同 0、舊 -1；不合法回 null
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

// 已隔離的版本 loader.bad：最多 LOADER_BAD_MAX 筆、新的在前；舊格式單一物件當一筆，壞資料當空清單
function parseBadList(raw) {
  let v;
  try { v = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : null; } catch (_) { return []; }
  const okEntry = (e) => isObj(e) && typeof e.signature === 'string' && HEX64_RE.test(e.signature);
  if (Array.isArray(v)) return v.filter(okEntry).slice(0, LOADER_BAD_MAX);
  return okEntry(v) ? [v] : [];
}

// 加一筆放最前面（同一個簽章不重複），超過上限丟最舊的
function addBadEntry(raw, entry) {
  return [entry, ...parseBadList(raw).filter((e) => e.signature !== entry.signature)].slice(0, LOADER_BAD_MAX);
}

// 程式本身的檢查：非空、位元組數不超限、標頭 @version 等於宣稱的版本。通過回 { bytes }（HMAC 直接用）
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

// 已存的覆蓋版紀錄。失敗時 keep：只有「還沒配對」（可能只是讀不到）保留，其餘清除；
// 和通行碼無關的檢查排在前面（壞掉的紀錄不論配對與否都清掉）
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

// 框架啟動片段的簽章：HMAC-SHA256(通行碼, 版本 + 換行 + 程式)
function frameBootSignature(token, version, code) {
  return hmacSha256Hex(token, `${version}\n${code}`);
}

// 已存的框架啟動片段 loader.frameBoot（{ schema, version, code, signature, origin, savedAt }）。
// 失敗時 keep：版本不比安裝版新（留著無妨）與「還沒配對」（可能只是讀不到）保留，其餘清除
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

// GET /userscript/latest 的回應。storedOverrideVersion＝寫入當下儲存裡的覆蓋版版本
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

// 啟動決策（計畫「啟動流程」第 2–5 步）；能不能動態執行（第 6 步）由外層另外判斷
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
  // 第二階段（乙）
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
  // 人名對照表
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
  fallbackEngineOf,
  fallbackNoteKey,
  engineNameOf,
  engineLabel,
  ENGINE_HINT_MS,
  webEngineSeenOf,
  backoffDelay,
  createScheduler,
  // 號碼牌傳輸層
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
  // 第二階段（丁）：瀏覽器段用的判斷
  BASE_FONT_RATIO,
  LINE_GAP_PX,
  CONTROLS_GAP_PX,
  HEALTH_POLL_MS,
  pictureRect,
  layerRect,
  stackBottomPx,
  controlsLiftPx,
  // 字幕位置可拖曳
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
  // 語音字幕拖出影片範圍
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
  settingsOutcome,
  isPlausibleToken,
  // 載入器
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
  // 第三階段：網頁文字翻譯（純邏輯）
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
  webMarkEncode,
  webMarkDecode,
  webMarkJoin,
  webCiteMark,
  WEB_FORMULA_MAX,
  webFormulaUnit,
  WEB_FORMULA_WORDS,
  WEB_SENT_ABBR,
  webSentencePieces,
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
  uiLangToStore,
  settingsCacheView,
  webSiteDecision,
  webAutoWanted,
  QUICK_SETTINGS_PATH,
  ballPanelPos,
  webAutoSiteState,
  // 第四階段：反白翻譯（純邏輯）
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
  // 第五階段：輸入框翻譯（純邏輯）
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
  // 第六階段：寫作輔助（純邏輯）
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
  // 第七階段：圖片翻譯（純邏輯）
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
  imageDensity,
  cssUrlOf,
  imageContentBox,
  parseObjectPos,
  imageCanvasLayout,
  // 翻譯畫面這一頁（純邏輯）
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
  // 讀不到畫面的閱讀器改請瀏覽器分享這個分頁（純邏輯）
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
  // 第八階段：直播字幕（純邏輯）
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
  // YouTube 一般影片的語音字幕（純邏輯）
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

// ===========================================================================
// 瀏覽器段
// ===========================================================================
// 只在這裡碰 DOM／GM／window。狀態用 diag() 印成 [yakuru:diag] 一行；絕不印內文、譯文、通行碼、設定、完整網址。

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
// 廣告倒數（真機 Edge 2026-12 確認：廣告整段都在、結束即移除；其他廣告元素的 class 是雜湊、不穩定）
const SEL_AD_TIMER = '.atvwebplayersdk-ad-timer-remaining-time';
const PLAYER_OPEN_CLASS = 'dv-player-fullscreen';
const DOM_SCAN_MS = 300;
const POSITION_WAIT_MS = 2000;           // 播放位置一直不知道（影片停著不播）也在這之後開始翻
const AUTH_RECHECK_MS = 15000;           // 停在 auth 時比對 GM 儲存的間隔

// shadow root 裡的樣式：外殼用 all:initial，每行都明確設字體、字級、行高、顏色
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
  // 常駐狀態標籤（畫面左上角）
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

// 診斷輸出：全檔唯一寫 console 的地方。只傳狀態、鍵名、長度、雜湊
function makeDiag() {
  const t0 = performance.now();
  return function diag(event, data) {
    try {
      console.info(DIAG_PREFIX, Math.round(performance.now() - t0), event, JSON.stringify(data || {}));
    } catch (_) { /* 忽略 */ }
  };
}

// 呼叫載入器給的函式：沒有或丟例外都不影響腳本
function callHost(host, name, arg) {
  try {
    if (host && typeof host[name] === 'function') host[name](arg);
  } catch (_) { /* 忽略 */ }
}

// 寫作面板的宿主（closed shadow root）：其他模組看到事件目標或焦點是它就不處理（第六階段修訂 9）
const WRITE_HOST_ID = 'yakuru-write';
function isWriteHost(n) {
  return !!n && n.nodeType === 1 && n.id === WRITE_HOST_ID;
}
// 圖片翻譯的按鈕與譯文框宿主（closed shadow root）：網頁翻譯、反白翻譯不碰它
const IMAGE_HOST_ID = 'yakuru-image';

// ---- 框架啟動流程（frameBootMain）----
// 框架裡（plans/imt-lite-web-embedded.md 第 4 項）：平常只向最上層打一聲招呼、聽它的回覆，其他什麼都不做
// （不讀設定、不連線、不掛觀察器、不輪詢、不決定跑哪一版）。最上層正在翻譯時才會回一個 sid；
// 訊息一定要是最上層視窗送的，而且 GM 儲存裡那個 sid 的紀錄確實開著、來源對得上，才啟動（網頁自己發的假訊息拿不出這樣的紀錄）。
// 啟動之後的事（跟著紀錄開始／還原）都在內層；這裡只繼續回應「再打一次招呼」。
// 該打招呼的時候（啟動、載入完、最上層來 ping）視窗太小就先欠著（owed），之後變成合格尺寸（resize）補打一次；
// 沒欠的（已經打過、已啟動）resize 不重送，還是太小的不排計時器。
// 同源大框架（A126：和最上層同源、佔最上層視窗一半以上，例如 fancybox 詳細頁）不等 sid：啟動、載入完、視窗變大（同一個 resize 防抖）
// 時量一次，夠大就直接啟動內層（sid 交 FRAME_NULL_SID＝沒有工作階段，舊版內層也收得下，只會待命等真的 sid），讓反白、圖片、輸入框、
// 寫作、Alt+A 在框架裡也能用。跨網域的框架讀最上層的 location 會丟例外＝不是同源，行為和以前一樣（resize 沒欠就直接返回）。
//
// 這個函式和 frameProto 一樣完全自足：只透過 host（外殼給的）與 proto（frameProto() 的回傳值）做事，不引用外面的任何名字。
// 兩個函式的原始碼合起來就是「框架啟動片段」（frameBootSource），所以改這裡不用重裝腳本；外殼內建的退路也是直接呼叫這一個。
//   host.boot(frame)＝握手成功後啟動（整個框架只生效一次）；host.safeGet(key, def)＝讀 GM 儲存；host.diag(name, data)＝記診斷；
//   host.realTop＝外殼取好的真正最上層視窗（沙箱裡看到的可能是包過一層的；拿不到是 null）；
//   host.on(target, type, fn, opts)＝掛事件；host.timer(fn, ms)／host.clearTimer(id)＝計時器。
// 事件與計時器一律經 host（外殼才能在片段出錯時解除乾淨；測試會檢查這裡沒有直接掛的寫法）。
// 這裡丟出去的例外會讓外殼把這一版片段隔離、改跑內建退路，所以只有「環境不給做」的地方才包 try（送訊息、讀頁面狀態）。
function frameBootMain(host, proto) {
  const { frameMsg, frameMsgOf, frameSizeOk, frameTopOrigin, parseFrameSession, frameSessionLive, frameSessKey, FRAME_RESIZE_MS } = proto;
  const { frameAreaOk, isWebOrigin, FRAME_NULL_SID } = proto;
  const top = window.top;
  const realTop = host.realTop || null;   // 訊息的來源和兩種最上層都比
  // 同源的最上層視窗（兩種最上層都試）；跨網域、沙箱框架回 null
  const sameTop = () => {
    let mine = '';
    try { mine = String(location.origin); } catch (_) { return null; }
    if (!isWebOrigin(mine)) return null;
    for (const t of [top, realTop]) {
      if (!t) continue;
      try { if (String(t.location.origin) === mine) return { win: t, origin: mine }; } catch (_) { /* 跨網域 */ }
    }
    return null;
  };
  const canLarge = !!sameTop();   // 跨網域的框架一開始就知道不會是大框架：resize 照舊只處理欠著的招呼
  let booted = false;
  let owed = false;          // 該打招呼卻因為太小沒打
  let resizeTimer = null;
  let peerCaps = [];         // 最上層宣告過的選配能力（收過它帶 caps 的訊息才知道；沒收過＝只會基線）
  const hello = () => {
    if (!frameSizeOk(window.innerWidth, window.innerHeight)) { owed = true; return; }
    owed = false;
    try { top.postMessage(frameMsg('hello'), '*'); } catch (_) { /* 內容沒有祕密：誰收到都無妨；送不出去就等下一次 */ }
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
  // 同源大框架：還沒啟動、現在夠大就直接啟動（沒有工作階段）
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
  hello();
  tryLarge();
  // 剛建立的框架可能還沒排版（寬高是 0）：載入完再打一次
  let ready = 'complete';
  try { ready = document.readyState; } catch (_) { ready = 'complete'; }
  if (ready !== 'complete') host.on(window, 'load', () => { hello(); tryLarge(); }, { once: true });
  // 一開始（或最上層來 ping 時）太小、之後才變大的框架（收合的區塊、晚排版的小工具）：補打一次。
  // 還沒啟動的同源框架（fancybox 先建一個很小的框再放大）：同一個防抖之後再量一次夠不夠大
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

// 框架啟動片段的原始碼：兩個自足函式原樣接起來（正規表示式等常數是字面值，照樣保留）。外殼用 compileLoaderFn(['host'], 這段) 編譯後執行
function frameBootSource() {
  return `(${frameBootMain.toString()})(host, (${frameProto.toString()})())`;
}

// ===========================================================================
// 載入器（外層啟動器）
// ===========================================================================
// 外層決定執行內建版或 GM 儲存裡較新的覆蓋版（下次載入才生效）。外層不能自己更新，所以只做決策、執行、隔離、計數、選單、背景下載。
// 保證兩者恰好啟動一個；覆蓋版啟動失敗的那次不再啟動內建版（避免兩份同時動頁面）。
// [shell-begin]

const LOADER_KEY_OVERRIDE = 'loader.override';   // { schema, version, code, signature, origin, savedAt }；清除＝寫空字串
const LOADER_KEY_DISABLED = 'loader.disabled';   // 布林：true＝不執行覆蓋版、不背景下載
const LOADER_KEY_FAIL = 'loader.fail';           // { signature, count }：執行中崩潰的次數（只是計數）
const LOADER_KEY_BAD = 'loader.bad';             // [{ signature, version, reason, at }]：已隔離的版本（覆蓋版與框架啟動片段共用），最多 8 筆、新的在前（parseBadList）
const LOADER_KEY_LAST_CHECK = 'loader.lastCheckAt'; // 數字：上一次背景檢查送出的時間（各分頁共用 10 分鐘間隔）
const LOADER_KEY_FRAME_BOOT = 'loader.frameBoot'; // { schema, version, code, signature, origin, savedAt }：框架啟動片段（新版在最上層啟動後發佈，publishFrameBoot）
const LOADER_KEY_SERVER_OFF = 'loader.serverOff'; // 布林：true＝伺服器回報自動更新已關閉（片段不再發佈、不再執行）；下一次查新版回 200 才解除
const LOADER_CHECK_GAP_MS = 10 * 60 * 1000;      // 兩次背景檢查至少相隔（預設；新版可經 host.configure 調整）
const LOADER_TIMEOUT_MS = 10 * 1000;             // 查新版的逾時（預設；同上）
// host.configure 的安全範圍
const LOADER_GAP_MIN_MS = 60 * 1000;
const LOADER_GAP_MAX_MS = 24 * 60 * 60 * 1000;
const LOADER_TIMEOUT_MIN_MS = 3 * 1000;
const LOADER_TIMEOUT_MAX_MS = 30 * 1000;
// 這些在 Tampermonkey 裡是閉包變數，覆蓋版拿不到，一律當參數傳入；順序＝loaderArgs
const LOADER_PARAMS = ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_info', 'unsafeWindow', '__IMT_LOADER__'];
// compileLoaderFn 核對原文用：外殼一開始（document-start，頁面的程式還沒跑）先存下原生的，頁面之後換掉也不受影響
const LOADER_FN_TO_STRING = Function.prototype.toString;
const LOADER_REFLECT_APPLY = Reflect.apply;
const LOADER_TT_POLICY_NAME = 'yakuru-loader';
let loaderTtPolicy = null;     // getTtPolicy 建好的政策（只建一次）
let loaderTtTried = false;     // 建過了（不論成敗都不再建）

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

// 執行環境資訊（原本啟動探針的兩個欄位；evalOk 由外層量）
function runtimeInfo() {
  const out = { sandboxMode: null, willUpdate: null };
  try {
    if (typeof GM_info === 'object' && GM_info) {
      out.sandboxMode = String(GM_info.sandboxMode || '').slice(0, 20) || null;
      if (typeof GM_info.scriptWillUpdate === 'boolean') out.willUpdate = GM_info.scriptWillUpdate;
    }
  } catch (_) { /* 忽略 */ }
  return out;
}

// 例外只記型別名稱：訊息可能夾帶程式或簽章片段
function errName(e) {
  return String((e && e.name) || 'Error').slice(0, 40);
}

// 這頁准不准動態執行（設定頁、X 等網站的 CSP 不准；YouTube 首頁是 Trusted Types 不准）。只是探測、沒有副作用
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

// 這頁能不能改走 Trusted Types＋eval：只判斷、不建政策（沒有副作用）
function ttEligible() {
  try {
    return isTtHost(location.hostname) && typeof trustedTypes !== 'undefined' && !!trustedTypes
      && typeof trustedTypes.createPolicy === 'function';
  } catch (_) {
    return false;
  }
}

// 真的要編譯時才建具名政策（原樣放行字串），建一次後快取；建不起來回 null（當成被擋，之後也不再試）
function getTtPolicy() {
  if (loaderTtTried) return loaderTtPolicy;
  loaderTtTried = true;
  try {
    const p = trustedTypes.createPolicy(LOADER_TT_POLICY_NAME, { createScript: (s) => s });
    if (p && typeof p.createScript === 'function') loaderTtPolicy = p;
  } catch (_) { /* 頁面的政策不准建：當成被擋 */ }
  return loaderTtPolicy;
}

// 編譯「已驗過簽章、不在隔離清單」的那一份（覆蓋版與框架啟動片段共用；探測不用它）。
// 回 { ok: true, fn, via: 'function'|'tt-eval' } 或 { ok: false, kind: 'syntax'|'blocked', via, why, name }（name＝例外型別）。
// 先用 new Function；被擋（不是語法錯誤）而且是 YouTube 才改用 Trusted Types 政策＋間接 eval。
// 拼字串再 eval 沒有 new Function「本體跳不出函式」的保證：回傳的必須是函式、原生 toString 取到的原文和包裝一字不差，
// 不符當內容有問題（隔離、不呼叫）。eval 丟 EvalError、建不了政策＝環境不准（不隔離）；丟其他例外＝本體跳出包裝執行了別的東西（隔離）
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

// 寫 GM 儲存：失敗只記一行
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

// 框架裡：握手流程（frameBootMain）有兩種來源——GM 儲存裡驗過的「框架啟動片段」（較新的版本在最上層啟動後發佈的），
// 或外殼內建的同一段流程（退路）。兩種都只透過這裡給的 host 做事；握手成功後 host.boot 才接著跑 bootLoaderMain。
// 片段是可信程式（和覆蓋版同一把簽章），不是沙箱；事件與計時器經 host 是為了出錯時解除得乾淨。
function bootFrame() {
  if (!/^https?:$/.test(String(location.protocol)) || isSettingsPage(location.href)) return;
  const diag = makeDiag();
  let realTop = null;   // 腳本沙箱裡的 window 可能是包過一層的；動態編出來的片段拿不到 unsafeWindow，由這裡先取好
  try { realTop = typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow.top : null; } catch (_) { realTop = null; }
  let bootDone = false;          // boot 整個框架只生效一次（片段與內建退路共用）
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

  // 一次執行（片段或內建退路）用的 host：記下它掛的每個事件與計時器，回呼包一層（丟例外 → onThrow）；
  // stop() 之後全部解除、之後的回呼都不再執行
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
        // 頁面環境不給掛（不是片段的錯）：略過
        try {
          target.addEventListener(type, wrapped, opts);
          regs.push({ target, type, wrapped, opts });
        } catch (_) { /* 忽略 */ }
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
        try { clearTimeout(id); } catch (_) { /* 忽略 */ }
      },
    };
    const stop = () => {
      dead = true;
      for (const r of regs.splice(0)) {
        try { r.target.removeEventListener(r.type, r.wrapped, r.opts); } catch (_) { /* 忽略 */ }
      }
      for (const id of timers) {
        try { clearTimeout(id); } catch (_) { /* 忽略 */ }
      }
      timers.clear();
    };
    return { host, stop };
  }

  // 內建退路：外殼自己帶的同一段流程。出錯和以前一樣不影響頁面、其餘回呼照常；只記第一次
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

  // 隔離片段：記進 loader.bad（之後不執行、同一份也不再發佈）；重讀儲存，仍是失敗的那一份才清
  // （別的分頁可能剛換成更新的版本，不可清掉人家的）
  function quarantine(rec, reason) {
    const entry = { signature: rec.signature, version: rec.version, reason, at: Date.now() };
    loaderWrite(diag, LOADER_KEY_BAD, JSON.stringify(addBadEntry(safeGet(LOADER_KEY_BAD, ''), entry)));
    const cur = parseLoaderJson(safeGet(LOADER_KEY_FRAME_BOOT, ''));
    if (cur && cur.signature === rec.signature) loaderWrite(diag, LOADER_KEY_FRAME_BOOT, '');
  }

  function runSnippet(rec) {
    const c = compileLoaderFn(['host'], rec.code);
    if (!c.ok && c.kind === 'blocked') {
      // 這個頁面不准動態執行：不清除、不隔離（換到准的頁面照用）
      runBuiltin('eval-blocked', c.why);
      return;
    }
    if (!c.ok) {
      // 編不過（語法錯誤、包裝核對不符）：還沒交出 host，隔離後改跑內建退路
      quarantine(rec, 'frame-compile');
      diag('loader-frame-fail', { mode: 'snippet', phase: 'compile', name: c.name, why: c.why });
      runBuiltin('compile-error', c.why);
      return;
    }
    const fn = c.fn;
    let failed = false;
    let scope = null;
    // 初始化到一半、或之後某個事件／計時器回呼丟例外：這份片段失效（回呼不再執行）、解除它掛的全部、隔離；
    // boot 還沒生效過才改跑內建退路（退路自己重新掛、重新打招呼；最上層本來就容忍重複的招呼）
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

  // 要不要用片段：任何一項不過就跑內建退路。通行碼只在儲存裡有「比安裝版新」的片段要驗簽時才讀（讀了只用來算簽章，不送出）
  function pickSnippet() {
    const raw = safeGet(LOADER_KEY_FRAME_BOOT, '');
    if (typeof raw !== 'string' || raw === '') return { reason: 'none' };
    if (safeGet(LOADER_KEY_DISABLED, false) === true) return { reason: 'disabled' };
    if (safeGet(LOADER_KEY_SERVER_OFF, false) === true) return { reason: 'server-off' };
    // 版本不比安裝版新就沒有意義（剛重裝完會是這一種）
    const peek = parseLoaderJson(raw);
    if (peek && parseSemver(peek.version) && compareVersions(peek.version, VERSION) !== 1) return { reason: 'not-newer' };
    const v = validateFrameBoot(raw, { builtinVersion: VERSION, token: readCredential(), origin: pairedOrigin(), maxBytes: FRAME_BOOT_MAX_BYTES });
    // 清紀錄前重讀：儲存裡仍是同一份才清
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
    // 這個頁面不准動態執行、也不能改走 Trusted Types（只有 YouTube 能）：不清除、不隔離（換到准的頁面照用）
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

// frame：null＝最上層；框架裡是 { sid, n, origin, … }（握手流程經 host.boot 給的，見 bootFrame），原樣交給內層。
// 框架裡不註冊選單、不查新版，只用已存的版本
function bootLoaderMain(frame) {
  const diag = makeDiag();
  const write = (k, v) => loaderWrite(diag, k, v);
  // 這頁准不准動態執行（設定頁的 CSP 不准）：只量一次
  const evalOk = canEval();
  const info = { evalOk, ...runtimeInfo() };
  let builtinStarted = false;
  let overrideEntered = false;
  let running = null;        // 執行中的覆蓋版 { signature, version }（執行中崩潰時核對）
  let booting = false;       // 正在同步呼叫覆蓋版
  let confirmed = false;     // 覆蓋版在啟動期間同步呼叫過 bootOk
  let checking = false;      // 背景檢查：同時只有一筆
  let lastCheck = -Infinity;
  let checkGapMs = LOADER_CHECK_GAP_MS;   // 查新版的間隔與逾時：新版啟動時可經 host.configure 調整一次
  let timeoutMs = LOADER_TIMEOUT_MS;
  let configured = false;
  // 這一次載入的結果（最上層 load 之後印成 loader-status）
  let status = { mode: 'none', active: null, via: 'builtin', reason: 'loader-error', why: null };

  const notifyPlayerOpen = () => { if (!frame) scheduleCheck(); };

  // host.configure({ checkGapMs, timeoutMs })：只收第一次；值夾在安全範圍內，不是有限數字的那一項維持預設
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
    } catch (_) { /* startBrowser 自己會記錄 */ }
  }

  // 隔離：重讀後再加（別的分頁可能剛寫過）；儲存裡仍是同一個簽章才清
  function quarantine(signature, version, reason) {
    write(LOADER_KEY_BAD, JSON.stringify(addBadEntry(safeGet(LOADER_KEY_BAD, ''), { signature, version, reason, at: Date.now() })));
    const cur = parseLoaderJson(safeGet(LOADER_KEY_OVERRIDE, ''));
    if (cur && cur.signature === signature) write(LOADER_KEY_OVERRIDE, '');
  }

  function runOverride(rec) {
    const c = compileLoaderFn(LOADER_PARAMS, rec.code);
    if (!c.ok && c.kind === 'blocked') {
      // 這個頁面不准動態執行：不清除、不隔離（換到准的頁面照用）
      diag('loader-fallback', { reason: 'eval-blocked', thisPage: 'builtin' });
      runBuiltin('eval-blocked', c.why);
      return;
    }
    if (!c.ok) {
      // 編不過（語法錯誤、包裝核對不符）：還沒交出 GM 函式，隔離後同一次載入改跑內建版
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
    // 啟動丟例外或沒回報成功：隔離；這一次載入不再啟動內建版
    const reason = threw ? 'boot-threw' : 'no-boot-ok';
    status = { mode: 'none', active: null, via: c.via, reason, why: null };
    running = null;
    quarantine(rec.signature, rec.version, reason);
    diag('loader-fallback', { reason, thisPage: 'no-script' });
  }

  // 覆蓋版執行中崩潰：同一個簽章累計 2 次才隔離（啟動期間的失敗由 runOverride 處理）
  function onRuntimeTeardown(reason) {
    if (reason !== 'error' || booting || !running) return;
    const cur = parseLoaderJson(safeGet(LOADER_KEY_OVERRIDE, ''));
    if (!cur || cur.signature !== running.signature) return;   // 已被換成別的版本：不動它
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

  // 各分頁共用的上次檢查時間；比現在還晚（時鐘被調過）當沒查過
  function sharedLastCheck(now) {
    const v = safeGet(LOADER_KEY_LAST_CHECK, 0);
    return typeof v === 'number' && Number.isFinite(v) && v <= now ? v : -Infinity;
  }

  // 背景更新：同時只有一筆、兩次至少隔 10 分鐘（這頁與各分頁共用的都看；間隔可經 host.configure 調整）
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
      const sentSig = storedOverrideSig();   // 送出時儲存裡覆蓋版的簽章：403 停用時只清這一份
      const sentFrameSig = storedSig(LOADER_KEY_FRAME_BOOT);   // 框架啟動片段也一樣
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

  // 伺服器把更新關掉（403 USERSCRIPT_UPDATE_DISABLED）：清掉覆蓋版與計數（不是隔離）；先重讀確認仍是送出時那一份。
  // 框架啟動片段也跟著停：記下 loader.serverOff（之後不再發佈、框架不再執行片段，下一次查新版回 200 才解除），
  // 並清掉已存的片段（同樣先重讀確認仍是送出時那一份）
  function clearForServerOff(sentOrigin, sentSig, sentFrameSig) {
    if (pairedOrigin() !== sentOrigin || safeGet(LOADER_KEY_DISABLED, false) === true) return false;
    if (safeGet(LOADER_KEY_SERVER_OFF, false) !== true) write(LOADER_KEY_SERVER_OFF, true);
    if (safeGet(LOADER_KEY_FRAME_BOOT, '') !== '' && storedSig(LOADER_KEY_FRAME_BOOT) === sentFrameSig) write(LOADER_KEY_FRAME_BOOT, '');
    if (storedOverrideSig() !== sentSig) return false;
    if (safeGet(LOADER_KEY_FAIL, '') !== '') write(LOADER_KEY_FAIL, '');
    return safeGet(LOADER_KEY_OVERRIDE, '') !== '' && write(LOADER_KEY_OVERRIDE, '');
  }

  // 寫入前全部重讀：伺服器、停用、隔離、當下的覆蓋版版本（新版必須更大）
  function onLatest(r, sentOrigin, sentSig, sentFrameSig) {
    try {
      const status = r && r.status;
      if (status === 403 && errorCodeOf(parseJsonSafe(r.responseText)) === 'USERSCRIPT_UPDATE_DISABLED') {
        diag('loader-update', { ok: false, reason: 'server-disabled', cleared: clearForServerOff(sentOrigin, sentSig, sentFrameSig) });
        return;
      }
      if (status !== 200) {
        // 其他 403（Host 檢查不過、錯誤碼不同、不是 JSON）／401／404／其他：不動已存的覆蓋版
        diag('loader-update', { ok: false, status, reason: status === 404 ? 'server-missing' : 'http-status' });
        return;
      }
      if (pairedOrigin() !== sentOrigin) {
        diag('loader-update', { ok: false, reason: 'origin-changed' });
        return;
      }
      // 查新版回 200＝伺服器的自動更新開著：解除「伺服器已關閉」的記號（片段恢復發佈與執行）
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
      write(LOADER_KEY_FAIL, '');   // 新的一版重新計數
      diag('loader-update', { ok: true, version: v.version });
    } catch (e) {
      diag('loader-error', { where: 'update', name: errName(e) });
    }
  }

  // 選單（外層註冊）：停用並清除／重新啟用。選單文字註冊後改不了，所以照註冊當下的狀態決定做什麼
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

  // 設定頁的 <html data-imt-loader>：off／none／已存覆蓋版的版本（不是 x.y.z 寫 invalid）；
  // <html data-imt-shell>：外殼版本（設定頁據此提示「外殼較舊，請重新安裝」；沒有這個屬性的舊安裝版＝第 1 版）
  function markSettingsPage(disabled, record) {
    let mark = 'none';
    if (disabled) mark = 'off';
    else if (typeof record === 'string' && record !== '') {
      const rec = parseLoaderJson(record);
      mark = rec && parseSemver(rec.version) ? rec.version : 'invalid';
    }
    whenDocumentElement((el) => {
      try { el.setAttribute('data-imt-loader', mark); } catch (_) { /* 忽略 */ }
      try { el.setAttribute('data-imt-shell', String(SHELL_VERSION)); } catch (_) { /* 忽略 */ }
    });
  }

  // 決策與執行（計畫「啟動流程」第 2–8 步）：任何意外都退回內建版，除非覆蓋版已經進場。
  // 只有真的要核對覆蓋版簽章時才讀通行碼（一般網站的常態完全不讀；網頁翻譯計畫設計第 10 節）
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
      // 這個頁面不准動態執行、也不能改走 Trusted Types（只有 YouTube 能）：不清除、不隔離（換到准的頁面照用）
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
  // 這一次載入跑的是哪一版、怎麼編的：載入完印一行（document-start 那一刻的訊息瀏覽器工具抓不到）；不排計時器
  try {
    const printStatus = () => {
      diag('loader-status', { mode: status.mode, active: status.active, builtin: VERSION, shell: SHELL_VERSION, via: status.via, reason: status.reason, why: status.why });
    };
    if (document.readyState === 'complete') printStatus();
    else window.addEventListener('load', printStatus, { once: true });
  } catch (e) {
    diag('loader-error', { where: 'status', name: errName(e) });
  }
  // 載入完就查新版：只在設定頁與 Prime Video 頁（一般網站不然每開一頁就帶通行碼連一次本機）；
  // 其他頁由內層在使用者觸發時經 notifyPlayerOpen 通知（內外層的約定名稱，不能改）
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

// ===========================================================================
// 載入器（外層啟動器）到此
// ===========================================================================

// 查新版的間隔與逾時要調整時填這裡（{ checkGapMs, timeoutMs }；外殼會夾在安全範圍內），不用重裝腳本；null＝用外殼的預設
const LOADER_TUNING = null;

// 最上層啟動成功後：把這一版的框架啟動流程（frameBootSource）連同簽章發佈到 GM 儲存，安裝版的外殼在框架裡驗過就用它
// （bootFrame）。只有以覆蓋版執行時才發佈——安裝版自己帶的那一份永遠不會比外殼新，發佈了也用不到；
// 而且覆蓋版啟動前外殼已經為了驗簽讀過通行碼（一般網站閒置時不為了這個多讀一次）。
// 條件：儲存裡沒有紀錄或紀錄比自己舊、沒停用、伺服器沒把自動更新關掉、這一版的片段沒被隔離過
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

function startBrowser(loaderHost) {
  const host = loaderHost && typeof loaderHost === 'object' ? loaderHost : null;
  if (window.top !== window.self) {
    // 框架裡：載入器交來工作階段（host.frame）才啟動，平常只有網頁翻譯（沒有懸浮球、快捷鍵、選單、反白、輸入框、寫作、圖片、字幕、設定頁）。
    // 同源大框架（A126）另外啟動反白、輸入框、寫作、圖片與 Alt+A 轉送（startFrameExtras）；仍然沒有懸浮球、選單、字幕、設定頁
    const f = host && isObj(host.frame) ? host.frame : null;
    if (!f || !isFrameSid(f.sid) || !isFrameSlot(f.n) || !isWebOrigin(f.origin)) return;
    const fdiag = makeDiag();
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
    callHost(host, 'bootOk', VERSION);
    return;
  }
  const diag = makeDiag();
  // 外殼（安裝版那一層）比這一版需要的舊：照樣跑（退到舊外殼做得到的），記一行；沒有 shell 這一欄的舊外殼＝第 1 版
  const shell = host && Number.isInteger(host.shell) && host.shell > 0 ? host.shell : 1;
  if (host && shell < SHELL_NEEDED) diag('loader-shell-old', { shell, needed: SHELL_NEEDED });
  if (LOADER_TUNING) callHost(host, 'configure', LOADER_TUNING);

  // 頁面相關的先做（Prime Video 要最早換 fetch），選單最後註冊；必要啟動都完成才回報 bootOk。附加功能啟動失敗只記一行
  let pv = null;
  let web = null;
  let sel = null;
  let inp = null;
  let wrt = null;
  let img = null;
  let live = null;
  let started = true;
  // Prime Video 站內播放器開／關（蓋滿分頁但不是全螢幕）：字幕模組偵測到時轉給其他模組；
  // 字幕先啟動，所以其他模組啟動後各補一次目前的值
  let sitePlayerOpen = false;
  const onSitePlayerOpen = (open) => {
    sitePlayerOpen = open;
    if (web) web.setSitePlayerOpen(open);
    if (sel) sel.setSitePlayerOpen(open);
    if (inp) inp.setSitePlayerOpen(open);
    if (wrt) wrt.setSitePlayerOpen(open);
    if (img) img.setSitePlayerOpen(open);
  };
  const href = location.href;
  const settingsPage = isSettingsPage(href);
  try {
    if (settingsPage) startSettingsPage(diag);
    else if (isPrimeVideoPage(href)) {
      pv = startPrimeVideo(diag, host, onSitePlayerOpen);
      started = pv.started === true;
    }
  } catch (e) {
    started = false;
    diag('startup-error', { message: errMsg(e) });
  }
  if (!settingsPage && (location.protocol === 'https:' || location.protocol === 'http:')) {
    // 語音字幕：YouTube、Twitch 一啟動就有；其他網站有影片開始播放才出現（Prime Video 回 null）；懸浮球小面板與選單照它多一列
    try {
      live = startLive(diag, host);
    } catch (e) {
      live = null;
      diag('live-error', { where: 'start', message: errMsg(e) });
    }
    try {
      web = startWebpage(diag, host, live);
      if (sitePlayerOpen) web.setSitePlayerOpen(true);
      web.bindImage(() => img);   // 懸浮球面板的「翻譯畫面上的圖」：圖片模組在後面才啟動，面板打開時才來拿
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
    // 輸入框翻譯沒啟動成功時寫作輔助照樣啟動，只是沒有「插入」
    try {
      wrt = startWrite(diag, host, inp && inp.field ? inp.field : null);
      if (sitePlayerOpen) wrt.setSitePlayerOpen(true);
    } catch (e) {
      wrt = null;
      diag('wrt-error', { where: 'start', message: errMsg(e) });
    }
    // 圖片翻譯也是附加功能：啟動失敗只記一行
    try {
      img = startImage(diag, host);
      if (sitePlayerOpen) img.setSitePlayerOpen(true);
      if (web) img.setTip(web.tip);   // 跟讀開始、結束的提示（懸浮球旁）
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

// 框架裡：同源的最上層視窗 { win, origin }；跨網域（讀最上層的 location 會丟 SecurityError）、沙箱框架（origin 是 'null'）回 null。
// 腳本沙箱裡的 window.top 和 unsafeWindow.top 可能不是同一個物件：兩種都試
function frameSameTop() {
  let mine = '';
  try { mine = String(location.origin); } catch (_) { return null; }
  if (!isWebOrigin(mine)) return null;
  const cands = [];
  try { cands.push(window.top); } catch (_) { /* 忽略 */ }
  try { if (typeof unsafeWindow !== 'undefined' && unsafeWindow) cands.push(unsafeWindow.top); } catch (_) { /* 忽略 */ }
  for (const w of cands) {
    if (!w || w === window) continue;
    try { if (String(w.location.origin) === mine) return { win: w, origin: mine }; } catch (_) { /* 跨網域 */ }
  }
  return null;
}

// 框架裡：現在算不算大框架（同源、佔最上層視窗一半以上）
function frameLargeNow() {
  const t = frameSameTop();
  if (!t) return false;
  try { return frameAreaOk(window.innerWidth, window.innerHeight, t.win.innerWidth, t.win.innerHeight); } catch (_) { return false; }
}

// 框架裡：最上層 <html> 上的 topId（沒有、格式不對回 ''）
function frameTopIdOf(t) {
  try {
    const v = t && t.win ? t.win.document.documentElement.getAttribute(FRAME_TOP_ATTR) : '';
    return isFrameSid(v) ? v : '';
  } catch (_) { return ''; }
}

// 同源大框架（A126：和最上層同源、佔最上層視窗一半以上）裡的附加功能：反白、輸入框、寫作、圖片，加上 Alt+A 轉給最上層。
// 啟動當下就夠大 → 馬上啟動；同源但還小（最上層正在翻、靠 sid 啟動的小框）→ 在框架自己的視窗聽 resize，第一次夠大時啟動、之後不再聽。
// 由大變小不收回（已啟動的功能只在使用者於框架裡操作時才連線）。跨網域的框架什麼都不做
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
    try { window.removeEventListener('resize', onResize); } catch (_) { /* 忽略 */ }
    go();
  };
  window.addEventListener('resize', onResize);
}

// ---- 選單（GM_registerMenuCommand）：web 只有一般網頁才傳。選單文字註冊後改不了，
// 所以「翻譯這一頁／顯示原文」是同一項，照當下狀態切換 ----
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
        // 出錯收尾後整頁停用到重新整理為止：選單開關不再動作，只記一行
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
    // 語音字幕：YouTube、Twitch 馬上註冊（這個位置）；其他網站等有影片開始播放才註冊，排在選單最後
    if (typeof live.whenReady === 'function') live.whenReady(addLive);
    else addLive();
  }
  // 翻譯畫面上的圖：游標第一次經過漫畫頁這類新來源的候選（或 Alt+P 找到）才註冊，排在選單最後；沒有候選時用懸浮球的小提示說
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

// ---- 設定頁：自動配對 ----
function startSettingsPage(diag) {
  diag('script-start', { page: 'settings', version: VERSION, readyState: document.readyState });
  // 只放版本；不論配對成功與否都寫，代表「腳本有執行」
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
      // 介面語言給 Prime Video 的選單用（選單在啟動時就要決定文字，讀不到設定）
      const ui = settingsView(json.settings).uiLang;
      if (ui) GM_setValue('uiLang', ui);
      const cached = storeSettingsCache(json.settings);
      diag('pair-result', { ok: true, status, origin, uiLang: ui || null, cache: cached });
    } catch (e) {
      diag('pair-result', { ok: false, status, reason: 'exception', message: errMsg(e) });
    }
  })();

  // 設定頁存檔成功會發 yakuru:settings-saved（約定的事件名，不帶資料）：重讀設定、改寫快照，
  // 一般網頁下次載入就照新值。讀的期間又收到 → 讀完再讀一次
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

// 設定快照：一般網頁閒置時只靠它決定掛不掛球；設定頁配對與存檔、觸發翻譯讀到設定時寫入
const SETTINGS_CACHE_KEY = 'settingsCache';

function storeSettingsCache(settings) {
  try {
    GM_setValue(SETTINGS_CACHE_KEY, JSON.stringify(settingsCacheFrom(settings)));
    return true;
  } catch (_) {
    return false;
  }
}

// ---- 字幕可拖曳（plans/imt-lite-subtitle-drag.md 設計 1–4；修訂 1 的 R1–R4）：直播字幕與 Prime Video 字幕共用 ----
// 只有字幕框（.cue）收滑鼠，字幕層其他部分照舊穿透給播放器。事件在 window 的捕獲階段處理：模組啟動時（document-start）就註冊，
// 排在網頁自己的監聽前面；沒有接手的事件第一行就放行。只接受受信任的滑鼠左鍵（R2）；只吞控制器接手的那一次按壓（R4）。
// 套用位置一律經 apply（R1）：出錯退回預設位置、這次掛載不再套用儲存的位置也不能拖，不往外丟（不會連字幕一起關掉）。
const SUB_DRAG_CSS = '.cue{pointer-events:auto;cursor:grab;user-select:none;-webkit-user-select:none;}';
const SUB_DRAG_EVENTS = Object.freeze(['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'mousedown', 'mouseup', 'click', 'dblclick']);
const SUB_POS_PROPS = Object.freeze(['left', 'right', 'width', 'max-width', 'transform']);   // 只有自訂位置才設的樣式（bottom 另外管）
const SUB_POS_MAX_WIDTH = `${SUB_STACK_WIDTH_PCT}%`;   // 和預設的 left:4%;right:4% 一樣寬：換行點不受字幕拖到哪裡影響

// o：win、doc、kind（live｜pv）、hostname、host()、stack()、shown()（字幕區塊有內容在顯示）、isGrip(路徑, 宿主)、
//    frame()（{ W, H, area } 字幕層座標；量不到回 null）、home(frame)（預設位置畫面上的 { cx, bottom }）、minBottom、
//    lift()（控制列出現時底邊至少要到的像素；沒出現回 null）、css(元素, 屬性, 值；'' ＝拿掉)、restore(stack)（回預設位置）、
//    load()／save(raw)（GM subPos）、firstCue()、report(action, data)
//    （語音字幕另給，plans/imt-lite-live-caption-ux.md 設計 A；Prime Video 不給就和以前一樣）rel: 'frame'＝存的比例相對字幕層（錨點）而不是
//    可停留範圍；band()＝控制列帶（播放器盒子的 { left, right, bottom }，字幕層座標；量不到回 null），不在拖曳中時避開；
//    homeFit＝預設位置也要整個在可停留範圍內，放不下才臨時改用像素夾回來（不寫入）
function createSubDrag(o) {
  const key = subPosKeyOf(o.kind, o.hostname);
  const toRatio = o.rel === 'frame' ? subPosAnchorRatio : subPosRatio;
  const toPixels = o.rel === 'frame' ? subPosAnchorPixels : subPosPixels;
  let disabled = false;     // 拖曳的事件處理出錯：整頁停用，之後事件一律放行
  let broken = false;       // 這次掛載套用位置出錯：不再套用儲存的位置、不能拖（下次掛載重來）
  let custom = null;        // 這次掛載讀到的儲存位置 { x, b }；null＝預設位置
  let applied = false;      // .stack 上現在有自訂位置的樣式
  let visual = null;        // 最後一次畫上去的位置（字幕層座標，含控制列抬升）
  let placed = null;        // 同上，但不含抬升
  let lastBox = null;       // 最後一次量到的字幕框大小 { w, h }（放開時字幕框已經不在畫面上也用它夾限）
  let press = null;         // 控制器接手的按壓 { id, x0, y0, from, moved }；放開、取消、失去抓取、視窗失焦時清掉
  let drag = null;          // 拖曳中的位置（還沒夾限）；有值時套用它而不是儲存值
  let swallowClick = false; // 接手的按壓放開了：緊接著的那一次 click 不給網頁
  let lastMoved = false;    // 剛放開的那一次有沒有拖過
  let ownClicks = 0;        // 連續幾次 click 是接手的按壓（兩次都是才吞 dblclick：播放器沒收到 click，也不能只收到 dblclick）
  let cleanClicks = 0;      // 其中連續幾次沒拖過（兩次都沒拖才回預設位置）
  let hitDone = false;      // 這次掛載做過命中檢查了
  let gripEl = null;        // 掛載時加的 <style>（停用時清空，字幕框回到不收滑鼠）
  const px = (v) => `${Math.round(v * 10) / 10}px`;

  function report(action, data) {
    try { o.report(action, data || {}); } catch (_) { /* 診斷本身出錯不影響 */ }
  }
  function cursor(on) {
    const h = o.host();
    if (!h) return;
    if (on) setImportant(h, { cursor: 'grabbing' });
    else h.style.removeProperty('cursor');
  }
  function release(id) {
    const h = o.host();
    try { if (h && typeof h.releasePointerCapture === 'function') h.releasePointerCapture(id); } catch (_) { /* 已經放掉了 */ }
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

  // 第一次顯示字幕時看字幕框中心點最上面的是不是我們的宿主（Prime Video 的播放器可能另有透明層蓋著）；只記列舉值
  function checkHit() {
    if (hitDone || !o.shown()) return;
    const h = o.host();
    const cue = o.firstCue();
    if (!h || !cue) return;   // 顯示中但這一刻沒有字幕框（Prime Video 兩句之間）：等有字幕框再看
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
      // 預設位置整個放得進可停留範圍（上下左右）：維持預設的樣式（像素和以前相同）。有一部分在外面（影片只露出上半、橫向捲動露出半邊）
      // 才改用像素夾回範圍內。判斷一律用「預設版面的框」：寬＝字幕層的 SUB_STACK_WIDTH_PCT、置中（預設樣式下 .stack 就是這麼寬；
      // 像素定位時 .stack 寬＝內容寬，不能拿來判斷），高照量到的（兩種定位的換行寬度相同，高度一樣）。這樣判斷結果只看影片與視窗的
      // 位置，不受目前是哪一種定位影響，不會在兩種之間來回切換
      const r0 = s.getBoundingClientRect();
      const h0 = finiteOr(r0.height, NaN);
      if (!(h0 > 0)) return;   // 量不到：這次不動
      want = o.home(f);
      if (subPosFits({ ...f, boxW: (f.W * SUB_STACK_WIDTH_PCT) / 100, boxH: h0, cx: f.W / 2, bottom: want.bottom })) { if (applied) restore(); return; }
    }
    if (!applied) {
      // 先換成「寬度＝內容寬」再量框的大小；中心先放在正中（和預設位置一樣），量到之後才移過去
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
    if (!(boxW > 0 && boxH > 0)) return;   // 量不到（還沒排版）：這次不套用，不算錯
    lastBox = { w: boxW, h: boxH };
    want = want || drag || toPixels(pos, f);
    const box = want && { ...f, boxW, boxH, cx: want.cx, bottom: want.bottom, minBottom: o.minBottom };
    // 拖曳中不避開控制列帶（跟著滑鼠走）；放開、重算時才避開，最後一律夾在可停留範圍內
    const c = box && (drag || typeof o.band !== 'function' ? subPosClamp(box) : subPosPlace({ ...box, band: o.band() }));
    if (!c) return;
    const lift = drag ? null : o.lift();   // 拖曳中不套抬升（滑鼠一動控制列就出現，套了字幕會跳）
    const bottom = Number.isFinite(lift) && lift > c.bottom ? lift : c.bottom;
    o.css(s, 'left', px(c.cx));
    o.css(s, 'bottom', px(bottom));
    placed = c;
    visual = { cx: c.cx, bottom };
  }

  // 所有呼叫點都經過這裡（R1）：出錯 → 這次退回預設位置、這次掛載停用拖曳與儲存的位置、記一筆，不往外丟
  function apply(where) {
    try {
      checkHit();
    } catch (_) { /* 命中檢查只是診斷 */ }
    try {
      applyNow();
    } catch (_) {
      broken = true;
      endPress();
      gripOff();
      try { restore(); } catch (_e) { /* 盡力 */ }
      report('error', { where });
    }
  }

  function save(pos) {
    try { o.save(writeSubPos(o.load(), key, pos, Date.now())); } catch (_) { /* 存不了：只影響下次 */ }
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
    if (press && e.pointerType === 'mouse') cancel('stale');   // 沒收到放開（例如在視窗外放開）又按下：上一次作廢
    const take = !press && e.isTrusted === true && e.button === 0 && e.pointerType === 'mouse' && e.isPrimary !== false && canGrip(e);
    if (!take) {
      if (!press) { swallowClick = false; ownClicks = cleanClicks = 0; }
      return;
    }
    custom = broken ? null : readSubPos(o.load(), key);   // 別的分頁可能改過
    const f = o.frame();
    const from = applied && visual ? visual : (f && f.W > 0 && f.H > 0 ? o.home(f) : null);
    if (!from || !Number.isFinite(from.cx) || !Number.isFinite(from.bottom)) return;
    e.preventDefault();   // 不送這次按壓的相容 mousedown／mouseup（click 照送，另外吞）
    e.stopImmediatePropagation();
    press = { id: e.pointerId, x0: finiteOr(e.clientX, 0), y0: finiteOr(e.clientY, 0), from, moved: false };
    try { o.host().setPointerCapture(e.pointerId); } catch (_) { /* 抓不到照樣能拖（window 的監聽不靠它） */ }
  }

  // 放開：移動過就存放開時的位置（那是使用者要的位置）。拖曳中字幕行過期、ALIGN／ROLL 切換讓字幕框暫時不在畫面上也一樣：
  // 用放開時的指標位置＋最後量到的框大小夾限；量不到才退回最後畫上去的位置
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
      const r = c && f ? toRatio(c.cx, c.bottom, f) : null;   // 夾限後的位置照實存（比例超過上限＝壞值才不存）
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
    e.stopImmediatePropagation();   // 拖曳中網頁不必看到移動；沒按在字幕上的移動照舊放行（滑鼠一動就顯示控制列）
    if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) { finish(false); return; }   // 左鍵已經放開卻沒收到放開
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
    if (swallowClick && e.button === 0 && e.detail !== 0) {   // detail 0＝鍵盤觸發的 click，不是這次按壓的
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
      try { endPress(); } catch (_) { /* 盡力 */ }
      gripOff();
      report('error', { where, message: errMsg(err) });   // 先記事件處理的錯（重新定位若也出錯另記一筆 where:'error'）
      try { apply('error'); } catch (_) { /* 盡力 */ }
    }
  };
  for (const t of SUB_DRAG_EVENTS) wrapped.push([t, wrap(t, handlers[t]), true]);
  wrapped.push(['blur', wrap('blur', onBlur), false]);
  for (const [t, fn, cap] of wrapped) o.win.addEventListener(t, fn, cap);

  return {
    // 新的字幕層掛上：讀一次儲存的位置、加上讓字幕框收滑鼠的樣式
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
    // 字幕層拿掉：拖曳中就當成取消（不寫入）
    detach(why) {
      try { cancel(why); } catch (_) { /* 盡力 */ }
      press = drag = null;
      applied = false;
      visual = placed = lastBox = null;
      gripEl = null;
    },
    // 拖曳中字幕被狀態藏掉（廣告、關掉、切到不顯示）：取消、不寫入，之後的移動、放開、click 交還網頁
    abort: (why) => { try { cancel(why); } catch (_) { /* 盡力 */ } },
    apply,
    dragging: () => !!press,
    dispose() {
      for (const [t, fn, cap] of wrapped) o.win.removeEventListener(t, fn, cap);
      wrapped.length = 0;
    },
  };
}

// ---- Prime Video：攔字幕 → 分段送翻譯 → 疊字幕。onPlayerOpenChange：播放器開關變化時通知 ----
function startPrimeVideo(diag, loaderHost, onPlayerOpenChange) {
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ---- 狀態（全部宣告在最前面，之後才掛 fetch 與觀察器）----
  let view = null;                 // settingsView() 的結果；null＝設定還沒讀到
  let renderEpoch = 0;             // 設定換了就加一（畫面鍵的一部分）
  let settingsIssue = null;        // 讀設定失敗時的提示鍵
  let settingsRetryMode = null;    // 'poll'｜'credential'
  let settingsCredHash = '';       // 失敗當下的通行碼雜湊（等它變了才再讀）
  let settingsInFlight = false;
  let settingsTimer = null;
  let userEnabled = true;          // 選單「開關翻譯（這個分頁）」
  let stash = null;                // 設定讀到前攔到的最新一份字幕 { url, text, seq, dl }
  let mediaSeq = 0;                // 影片來源序號：一次換來源的第一個 emptied（或 <video> 換成別的元素）加一；和字幕軌世代分開
  let emptiedArmed = true;         // 下一個 emptied 算不算換來源：算過就關，loadstart／換元素才重開（啟動時視為已有 loadstart）
  let downloadNo = 0;              // 下載編號：fetch 每被呼叫一次加一（只增不減，不隨影片來源歸零）
  let adoptedDl = 0;               // 目前採用那一份字幕的下載編號
  const nativeNodeIds = new WeakMap(); // 原生字幕節點 → 流水號（分辨「跳轉前留下的」節點用，只在記憶體）
  let nativeNodeSeq = 0;
  let posKnown = false;            // 這個影片來源的播放位置已知（計畫 4.5「從哪一段開始」）
  let posWaitTimer = null;         // 等播放位置的 2 秒保險
  let authTimer = null;            // 停在 auth 時，每 15 秒比對 GM 儲存的通行碼有沒有換
  let authKeyHash = '';            // 被拒絕（401／403）的那個翻譯請求送出時的通行碼雜湊（停在 auth 後的比對基準）
  let player = null;
  let playerOpen = false;
  let reportedOpen = false;        // 最後一次經 onPlayerOpenChange 說的是「開著」
  let video = null;
  let lastVideo = null;
  let host = null;                 // 字幕層外殼（shadow root 的宿主）
  let stackEl = null;
  let toastsEl = null;
  let stackShown = false;
  let areaLogged = false;          // 這次掛上字幕層之後記過 pos-area 診斷了
  let hideStyleEl = null;
  let layout = null;
  let liftNow = null;              // 控制列出現時字幕底邊至少要到的像素（controlsLiftPx）；沒出現是 null。拖過的位置用
  let rafId = null;
  let frameCheckId = null;
  let healthTimer = null;
  let healthInFlight = false;
  let docScanTimer = null;
  let statusEl = null;             // 常駐狀態標籤（字幕層裡）
  let statusText = null;           // 目前顯示的文字（null＝還沒畫過）
  let statusKey = null;            // 目前的狀態鍵（診斷只在變化時記）
  let offsetEl = null;             // 微調的提示（原地更新）
  let offsetTimer = null;
  let adOn = false;                // 播放器的廣告倒數在不在（SEL_AD_TIMER）
  let alignAuto = null;            // 自動偏移（毫秒）；跟著影片來源，換字幕軌沿用、換片歸零
  let alignAutoSeq = -1;           // alignAuto 屬於哪個影片來源序號
  // 偏移可不可信（跟著 alignAutoSeq；換來源自動回 none，見 alignStateNow）：
  // none＝這支影片還沒有偏移｜confirmed＝樣本確認過｜provisional＝廣告長度暫定、等樣本｜untrusted＝原本有偏移但這次廣告長度不可信（藏譯文等樣本）
  let alignState = 'none';
  let alignProvisionalBase = null; // 暫定之前的偏移（暫定被跳轉撤銷時還原）
  let alignProvisionalFrom = 'none'; // 暫定之前的狀態：'confirmed'（撤銷→untrusted）｜'none'（撤銷→回 none、不藏譯文）
  let adTrack = null;              // 廣告進行中的快照 { startMs, seq, seeked, baseAuto, baseState, anchorMs }
  // 片中廣告期間跳轉過：廣告結束時建的偏移窗口 { base, lo, hi, prev（廣告開始時的狀態）}（adAnchorWindow）；
  // 不可信期間某句只對得上窗口內一處 → 先暫定顯示（alignAnchorProv）。用過一次被推翻、跳轉、換來源、下一次廣告就清掉
  let alignAnchor = null;
  let alignAnchorProv = false;     // 目前的暫定偏移來自窗口（還沒被樣本證實）
  let lastNativeMs = null;         // updateNative 上一次看到的播放時間（跳轉診斷的 prevMs）
  const sessionOffsets = new Map(); // 認不出作品時的手動微調：字幕軌雜湊 → 毫秒（只在這次）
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
      speakers: [],                // 這一集的說話者（extractSpeakers；診斷只記數量）
      glossary: null,              // 這次播放固定用的對照表 [{ source, target }]；null＝不帶
      glossaryState: 'none',       // none｜pending｜ready｜failed
      glossaryAsked: false,        // 一個工作階段只要一次（失敗、逾時、被取消都不再要）
      glossaryReq: null,           // 還沒回來的對照表請求 { dead, ctrl }
      // 首幾句搶先翻譯（號碼牌模式）：一個工作階段最多送一次，小段真的送出才算用掉
      firstLinesArmed: true,
      firstLinesReq: null,         // 還沒回來的小段 { dead, ctrl, chunk, t1 }
      firstLinesIds: new Set(),    // 由小段填入的句子 id（完整段回來時不覆蓋，畫面不換字）
      toasts: new Set(),
      native: 'on',
      nativeAnchorMs: null,        // 最近一次跳轉／開始播放／工作階段開始時的原始影片時間（毫秒）
      nativeMiss: null,            // nativeMissingStep 的狀態（累計、上次觀察、在哪個位置看到過節點；null＝重新開始）
      nativeStaleKey: '',          // 最近一次跳轉當下掛著的原生字幕節點 key（身分＋內容雜湊；''＝沒有）
      lastRenderKey: null,
      // 自動對齊（修訂 2）
      textLookup: null,            // 字幕檔文字 → 位置（第一次取樣時才建）
      alignLastKey: null,          // 上次看到的原生字幕 key（null＝還沒觀察過：第一次只當基準）
      alignSkip: false,            // 跳轉／廣告結束後第一句不取（多半從句子中間開始）
      alignSamples: [],
      aligning: false,             // 廣告結束後、重新確認前
      aligningUntil: 0,            // 最多等到這個播放時間（毫秒）
      // 手動微調（修訂 4、5）
      offsetKey: '',               // GM 儲存鍵（作品 ID｜字幕軌雜湊）；''＝認不出作品，只存在這次
      offsetPathKey: '',           // 字幕軌雜湊（只存在這次時用）
      manualMs: null,              // 這條字幕軌的手動偏移；null＝用設定的 offsetMs（全域預設）
      seeked: false,               // 開始翻譯後跳轉過（狀態標籤用「這段翻譯中…」）
      skipNoticeDone: false,       // 「字幕已是…」顯示過了
      skipNoticeTimer: false,
      // 引擎提示（plans/yakuru-engine-hint.md）：這條字幕軌第一筆成功回應的實際引擎；看過 fallback（暫時改用別的引擎）就作廢
      engineHint: '',
      engineHintDone: false,       // 顯示過了（或作廢）
      engineHintTimer: false,
    };
  }
  let S = newSessionState(0);

  const life = createLifecycle({
    log: (label, e) => diag('error', { where: label || null, message: errMsg(e) }),
    onTeardown: (reason) => onTeardown(reason),
  });
  const guard = life.guard;

  // 號碼牌傳輸層跟著頁面（不是每一集）；換集時排程器 stop() 會 abort 各筆，teardown 時 reset()
  const transport = createTicketTransport({
    request: ticketRequest,
    setTimer: (fn, ms) => setTimeout(guard(fn, 'ticket-timer'), ms),
    clearTimer: (h) => clearTimeout(h),
    now: () => performance.now(),
    onDiag: (event, data) => diag(event, data),
  });

  // ---- 1) 最先做：換掉頁面的 fetch（document-start，要在頁面腳本之前）----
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
  // 讀不讀字幕副本只看設定、不看選單開關：關掉時照常更新工作階段，再開才用得到最新那份（計畫 4.2）
  function captureFeature() {
    return featureDecision({ userEnabled: true, view, hostname: location.hostname });
  }
  function uiLang() {
    return pickUiLang((view && view.uiLang) || safeGet('uiLang', ''), navigatorLang());
  }

  // ---- 2) 攔字幕 ----
  // fetch 被呼叫的當下記下影片來源序號與下載編號（計畫 4.2）；字幕網址才同步確認 video 是不是目前掛著的那個，
  // 換了就當場重掛。不像字幕的不查 DOM（序號 null），回應端靠最終網址認出時才補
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

  // 設定把功能關掉時直接放行，不讀副本
  function onFetchResponse(res, input, tag) {
    if (captureFeature().state === 'off') return;
    const url = (res && typeof res.url === 'string' && res.url) || requestUrlOf(input);
    if (!isSubtitleUrl(url)) return;
    // 靠重新導向後的網址才認出是字幕：這時才確認序號（判不出上一集晚到，只擋讀取期間的換集）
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
    try { subHost = new URL(url).hostname; } catch (_) { /* 忽略 */ }
    diag('subtitle-captured', { host: subHost, pathHash, bytes: r.bytes, gen: S.gen });
    // 之後影片來源換了（上一集太晚到的回應）→ 丟棄
    if (tag.seq !== mediaSeq) {
      diag('subtitle-stale', { pathHash, reason: 'media-changed', fetchSeq: tag.seq, mediaSeq });
      return;
    }
    // 同一個來源內比目前採用那份更早開始的下載 → 丟棄（晚到的舊字幕軌不能蓋掉後選的）
    const newestDl = Math.max(adoptedDl, stash ? stash.dl : 0);
    if (!(tag.dl >= newestDl)) {
      diag('subtitle-stale', { pathHash, reason: 'older-download', dl: tag.dl === undefined ? null : tag.dl, newestDl });
      return;
    }
    if (!looksLikeTtml(r.text)) diag('subtitle-not-ttml', { pathHash });
    const f = captureFeature().state;
    if (f === 'off') return;
    if (f === 'unknown') {
      // 設定還沒讀到：只暫存最新一份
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
    // 讀不懂的候選不取代正在用的工作階段
    const parsed = parseTtml(text);
    if ((parsed.cues.length === 0 || !looksLikeTtml(text)) && S.cues.length > 0) {
      diag('subtitle-unusable', { gen: S.gen, track: shortHash(key), cues: parsed.cues.length, ttml: looksLikeTtml(text) });
      return;
    }
    if (dl > adoptedDl) adoptedDl = dl;
    newGeneration('new-track');
    beginSession(key, parsed, url);
  }

  // ---- 3) 播放工作階段（世代）----
  function newGeneration(reason) {
    const old = S;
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
      // 只關這個分頁的翻譯時照常更新工作階段，但不提示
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
    // 說話者清單：真的要開始翻譯時才拿去要對照表
    const speakers = extractSpeakers(parsed.cues);
    S.speakers = speakers;
    // 作品名在快取鍵裡：一個工作階段只決定一次
    const ti = decideTitle();
    S.title = ti.title;
    diag('session-new', { ...base, chunks: chunks.length, longCues: skipped.length, skipped: false, reason: null, titleSource: ti.source, speakers: speakers.length });
    // 廣告後偏移還沒被樣本確認（換字幕軌、或廣告結束後才抓到字幕）：照樣「對齊中」等確認
    const ast = alignStateNow();
    if (ast === 'provisional' || ast === 'untrusted') {
      S.aligning = true;
      S.aligningUntil = rawTimeMs() + ALIGN_PENDING_MS;
    }
    ensureTranslating(false);
    refresh();
  }

  // ---- 手動微調（步驟 4、修訂 4、5）：逐作品＋字幕軌存 GM；認不出作品只存在這次。沒有存過 → 用設定的 offsetMs ----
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
      } catch (_) { /* 存不了就只在這次 */ }
    }
    if (S.offsetPathKey) sessionOffsets.set(S.offsetPathKey, ms);
    return 'session';
  }

  // 快捷鍵只在字幕工作階段有效（播放器開著、已抓到字幕、要翻譯）。
  // 這次按鍵是不是微調鍵、而且現在該由我們處理：是 → 'earlier'｜'later'；不是 → null
  function offsetKeyFor(e) {
    const path = e && typeof e.composedPath === 'function' ? e.composedPath() : [];
    const el = (path && path[0]) || (e && e.target);
    const editable = !!el && (el.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(String(el.tagName || '').toUpperCase()));
    const act = offsetKeyAction(e, editable);
    if (!act) return null;
    if (life.isDead() || !playerOpen || feature().state !== 'on' || S.trackKey === null || S.cues.length === 0 || S.skipped) return null;
    return act;
  }

  // 由我們處理的那次按鍵不讓它往下傳：播放器自己有鍵盤快捷鍵（單按 < > 是調播放速度，所以微調用 Alt＋逗號／句點，單按的留給它）。
  // 不知道播放器聽的是 keydown、keypress 還是 keyup，所以三種都擋；不歸我們處理時（輸入框、沒有字幕工作階段、沒按 Alt）一律放行
  function swallowKey(e) {
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  }

  // 「同一次按鍵」用實體鍵認，不重看字元與修飾鍵：先放 Alt 再放句點，keyup 已經沒有 Alt；
  // 按下之後工作階段結束也一樣——按下時被我們吃掉的那顆鍵，後面的 keypress／keyup 一律跟著吃掉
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

  // 視窗失焦時 keyup 收不到：清掉，免得下次按同一顆鍵被誤擋
  function onKeyBlur() {
    swallowedKeys.clear();
  }

  function onKeyDown(e) {
    const act = offsetKeyFor(e);
    if (!act) {
      const id = keyIdOf(e);
      // 按住連發途中先放開 Alt：後面重複的 keydown 還是同一次按鍵，照樣擋、不再調整（不然 Alt＋Shift＋句點會漏一個 > 給播放器）
      if (e.repeat === true && swallowedKeys.has(id)) {
        swallowKey(e);
        return;
      }
      swallowedKeys.delete(id);   // 新的一次按下不歸我們 → 它後面的事件也不歸我們（上次的 keyup 可能沒收到）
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

  // ---- 4) 翻譯排程 ----
  function canTranslate() {
    return !life.isDead() && feature().state === 'on' && playerOpen && S.chunks.length > 0 && !S.skipped;
  }

  // 時間基準（修訂 3）：校正後位置＝播放時間 − 自動偏移 − 手動偏移（渲染與排程優先段用）；
  // 原生字幕缺失判定只扣自動偏移（rawTimeMs() − autoMs()）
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

  // 偏移變了（自動確認或手動微調）：目前所在段跟著變才重排（scheduler.seek 會取消在飛的請求）
  function recheckChunk(before) {
    if (!S.scheduler || S.chunks.length === 0) return;
    const now = currentChunk();
    if (now !== before) {
      abortFirstLines(S, 'recheck');
      S.scheduler.seek(now);
    }
  }

  // force：使用者重新開啟或重設通行碼時，連因錯誤停止的也重新開始
  function ensureTranslating(force) {
    if (!canTranslate()) return;
    // 人名對照表：有說話者且還沒要過 → 先要一次，回來（或確定拿不到）再進來
    if (S.glossaryState === 'pending') return;
    if (!S.glossaryAsked && S.speakers.length > 0) {
      if (requestGlossary()) return;   // 送出時就失敗 → 當作拿不到表，往下照常啟動
    }
    if (!S.scheduler) {
      // 第一次啟動要等播放位置已知（續看時播放器之後才跳到上次的位置）
      if (!positionReady()) {
        armPosWait();
        return;
      }
      clearPosWait();
      S.scheduler = makeScheduler(S.gen);
    } else {
      const st = S.scheduler.getState();
      if (st.state === 'translating') return;
      if (!force && !(st.state === 'idle' || (st.state === 'stopped' && !st.stopReason))) return;
    }
    clearHealthPoll();
    clearAuthWatch();
    S.scheduler.start(S.chunks, currentChunk(), { done: S.doneChunks });
  }

  // ---- 人名對照表：整次播放固定一份（計畫步驟 3）。失敗就不帶表照常翻、不提示（連線或通行碼問題由段落請求處理）。
  // 回 true＝已送出；false＝送出時同步拋例外，呼叫端照常啟動 ----
  function requestGlossary() {
    const sess = S;
    sess.glossaryAsked = true;
    sess.glossaryState = 'pending';
    const body = { speakers: sess.speakers.slice(), targetLang: view.targetLang };
    if (sess.title) body.title = sess.title;
    const t1 = performance.now();
    const req = { dead: false, ctrl: null };
    sess.glossaryReq = req;
    // 記下結果；已取消、工作階段換了或已有結果 → 丟棄回 false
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
    // 期限從送出算起（含伺服器自檢、排隊、執行）
    try {
      req.ctrl = gmRequest('POST', '/translate/glossary', body, GLOSSARY_TIMEOUT_MS, 'glossary', (r) => {
        if (finish(r)) ensureTranslating(false);
      });
    } catch (_) {
      // 送出時同步拋例外 → 當失敗（不重試）回 false；回呼已在拋出前跑完或已作廢 → 回 true
      return !finish({ status: 0, failure: 'dispatch' });
    }
    return true;
  }

  // 取消對照表請求：先作廢再 abort（abort 可能同步呼叫 onabort）
  function abortGlossary(sess) {
    const req = sess.glossaryReq;
    if (!req) return false;
    sess.glossaryReq = null;
    req.dead = true;
    try { if (req.ctrl && typeof req.ctrl.abort === 'function') req.ctrl.abort(); } catch (_) { /* 忽略 */ }
    return true;
  }

  // 取消還沒回來的首幾句小段：先作廢再 abort（abort 可能同步回呼）。回 true＝有取消
  function abortFirstLines(sess, why) {
    if (!sess || !sess.firstLinesReq) return false;
    const req = sess.firstLinesReq;
    sess.firstLinesReq = null;
    req.dead = true;
    try { if (req.ctrl && typeof req.ctrl.abort === 'function') req.ctrl.abort(); } catch (_) { /* 忽略 */ }
    diag('first-lines-abort', { gen: sess.gen, chunk: req.chunk, why: String(why || ''), ms: Math.round(performance.now() - req.t1) });
    return true;
  }

  // ---- 從哪一段開始（計畫 4.5）：已在播就立刻，否則等 playing／seeked／timeupdate，另加 2 秒保險 ----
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

  // 在飛上限：號碼牌模式用伺服器的 concurrency（1–4），已知不支援維持 2
  function makeScheduler(gen) {
    const mine = () => S.gen === gen && !life.isDead();
    return createScheduler({
      send: (chunk, opts) => sendChunk(chunk, gen, opts),
      setTimer: (fn, ms) => setTimeout(guard(fn, 'sched-timer'), ms),
      clearTimer: (h) => clearTimeout(h),
      random: Math.random,
      maxInFlight: transport.supported() !== false && view ? view.concurrency : 2,
      // 排程器會吞掉回呼的例外，所以先包 guard（出錯就 teardown）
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
    // 一個工作階段只要一次對照表，每一段都帶同一份
    if (S.glossary && S.glossary.length) body.glossary = S.glossary;
    if (chunk.context && chunk.context.length) body.context = chunk.context;
    return body;
  }

  // 送出當下記下通行碼雜湊、隨結果帶回（收到 401／403 時的比對基準）
  function ticketRequest(path, body, timeoutMs, cb) {
    const keyHash = keyHashNow();   // gmRequest 在同一個同步段讀同一個值
    return gmRequest('POST', path, body, timeoutMs, 'ticket', (r) => cb(Object.assign({}, r, { keyHash })));
  }

  // 一段的翻譯請求：走號碼牌傳輸層；回 unsupported（舊伺服器或 ticketMode 關著）→ 同一個控制柄改同步重送，之後整頁同步
  function sendChunk(chunk, gen, opts) {
    if (transport.supported() === false) return sendChunkSync(chunk, gen);
    const body = chunkBody(chunk);
    const t1 = performance.now();
    // 已作廢（排程器 abort 過）：不改狀態、不發診斷、不退回同步
    let dead = false;
    let inner = null;   // 目前在用的底層控制柄（傳輸層，或退回後的同步送法）
    // 首幾句搶先翻譯：這一段是目前播放位置所在的段、還沒用掉機會、不在廣告中、比小段長 → 拿到號碼牌（沒命中快取）時另送小段。
    // 不看在飛上限：伺服器給 urgent 一個臨時名額，不佔一般段的
    const wantFirstLines = S.gen === gen && S.firstLinesArmed && !S.firstLinesReq && !adOn
      && chunk.cues.length > FIRST_LINES_MAX_CUES && chunk.index === currentChunk();
    // 收到 202 的當下再確認一次：跳轉後被排程器留下的在途段晚到 202 時，它已經不是目前段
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
        // auth 的比對基準＝收到 401／403 那一筆送出時的通行碼；reject 之前記下
        if (S.gen === gen && stopReasonOf(e) === 'auth' && typeof e.keyHash === 'string') authKeyHash = e.keyHash;
        if (e.kind !== 'abort') {
          diag('chunk-reply', { gen, chunk: chunk.index, status, failure: e.kind === 'http' ? null : e.kind, code, ms, xCache: null, via: 'ticket' });
        }
        reject(e.kind === 'http' ? { kind: 'http', status, code: code || '' } : { kind: e.kind });
      });
    });
    return {
      promise,
      abort: () => {
        dead = true;   // 先作廢再 abort：底層 abort 可能同步回呼
        try { if (inner && typeof inner.abort === 'function') inner.abort(); } catch (_) { /* 忽略 */ }
      },
      promote: () => {
        if (dead) return;
        try { if (inner && typeof inner.promote === 'function') inner.promote(); } catch (_) { /* 忽略 */ }
      },
    };
  }

  // 首幾句小段：不經排程器（不佔在飛上限、不改排程狀態），帶 urgent 與自己的總期限。
  // 成功只填還沒有譯文的句子；失敗一律靜默放棄（不動排程狀態、通行碼比對基準、提示、輪詢），完整段照常補上
  function sendFirstLines(chunk, gen) {
    if (S.gen !== gen || life.isDead() || !S.firstLinesArmed || S.firstLinesReq || S.doneChunks.has(chunk.index) || transport.supported() === false) return;
    const small = buildFirstLinesChunk(S.cues, chunk, mediaTimeMs());
    if (!small) return;   // 不算用掉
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
          if (sess.translations.has(c.id)) continue;   // 完整段已先填好：不覆蓋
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

  // 同步送法（0.3.x 起的 POST /translate/subtitles：一筆請求等到翻完）
  // Claude Code 無法使用、伺服器暫時改用本機模型翻這一段：提示一次（同一工作階段同一個鍵只一次；舊世代的不提示）
  function noteFallback(gen, res) {
    const key = fallbackNoteKey(fallbackEngineOf(res));
    if (key && S.gen === gen) showToastOnce(key);
  }

  // 這條字幕軌用哪個引擎（plans/yakuru-engine-hint.md）：第一筆成功回應帶的 engine 記下來，由左上角狀態標籤顯示一陣子。
  // 回應帶 fallback（暫時改用別的引擎）→ 只留既有的備援提示，這條字幕軌不再出引擎提示（顯示中的也收起）；舊世代、舊伺服器（沒有 engine）不理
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
    // 已作廢：被取消的舊請求遲到成功或 401 時，不能先改狀態或發診斷
    let dead = false;
    const sentKeyHash = keyHashNow();   // 這個請求送出時用的通行碼（gmRequest 在同一個同步段讀同一個值）
    const promise = new Promise((resolve, reject) => {
      ctrl = gmRequest('POST', '/translate/subtitles', body, TRANSLATE_TIMEOUT_MS, 'translate', (r) => {
        if (dead) { reject({ kind: 'abort' }); return; }
        const ms = Math.round(performance.now() - t1);
        const code = r.json ? errorCodeOf(r.json) : null;
        if (S.gen === gen) S.chunkMeta.set(chunk.index, { ms, xCache: r.xCache || null });
        // auth 的比對基準＝送出時用的值、不是現在儲存裡的（計畫 4.5）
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
          reject({ kind: 'http', status: r.status, code: code || '' });
        }
      });
    });
    return {
      promise,
      abort: () => {
        dead = true;   // 先作廢再 abort：底層 abort 可能同步呼叫 onabort
        try { if (ctrl && typeof ctrl.abort === 'function') ctrl.abort(); } catch (_) { /* 忽略 */ }
      },
    };
  }

  function onChunkDone(i, r) {
    const m = S.chunkMeta.get(i) || {};
    const chunk = S.chunks[i];
    if (r.ok) {
      // 小段先填好的句子不覆蓋（畫面上正在顯示的譯文不換字）
      for (const c of r.cues) if (!S.firstLinesIds.has(c.id)) S.translations.set(c.id, c.text);
      S.doneChunks.add(i);
      // 完整段先回：同一段的小段作廢（遲到也不寫）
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
    // 譯文到了立刻重算（暫停中也會從只有原文變成雙語）
    if (r.ok) refresh();
  }

  function onSchedStatus(st) {
    const prev = S.schedStatus;
    S.schedStatus = { state: st.state, done: st.done, failed: st.failed, total: st.total, stopReason: st.stopReason };
    if (!prev || prev.state !== st.state || prev.done !== st.done || prev.failed !== st.failed || prev.stopReason !== st.stopReason) {
      diag('sched-status', { gen: S.gen, ...S.schedStatus });
    }
    // 停在 auth 時先比一次：請求在飛時就已重新配對 → 直接接著翻
    if (st.state === 'stopped' && st.stopReason === 'auth' && canTranslate() && authKeyChanged()) {
      diag('auth-recheck', { gen: S.gen, changed: true, when: 'stop' });
      ensureTranslating(true);
      return;
    }
    // 「翻譯中 n/m」改在常駐狀態標籤（步驟 3）；其餘照舊一次性提示
    const key = toastKeyForStatus(st);
    if (key && key !== 'translating') showToastOnce(key);
    if (st.state === 'stopped' && (st.stopReason === 'unreachable' || st.stopReason === 'shutdown')) startHealthPoll();
    if (st.state === 'stopped' && st.stopReason === 'auth') startAuthWatch();
    refresh();
  }

  // ---- 通行碼不對而停止之後（計畫 4.5）：每 15 秒只比對 GM 儲存（不打網路），換了就接著翻 ----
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

  // ---- /health 輪詢（只在「連不上／中途斷線／伺服器重啟中」停止時）----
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
      // 不比對世代：請求在飛時換了集、新一集也停在連不上時，仍要由這裡接著輪詢
      if (!waitingForServer() || !canTranslate()) return;
      if (!ok) {
        startHealthPoll();
        return;
      }
      // 從目前播放位置那一段接著翻（不是斷線前的順序）
      S.scheduler.retryFailed(currentChunk());
    });
  }

  // ---- 設定 ----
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
    gmRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, 'settings', (r) => {
      settingsInFlight = false;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) {
        settingsFailed(out, r.status, r.failure, credHash, why);
        return;
      }
      // 回應裡的 settings 含通行碼：只抽需要的欄位，原始回應不留
      storeSettingsCache(r.json.settings);
      onSettingsView(settingsView(r.json.settings), r.status, why);
    });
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
    try { if (v.uiLang) GM_setValue('uiLang', v.uiLang); } catch (_) { /* 忽略 */ }
    const f = feature();
    diag('settings-loaded', { ok: true, status, feature: f.state, reason: f.reason, why });
    const st = stash;
    stash = null;
    if (st && st.seq !== mediaSeq) diag('subtitle-stale', { pathHash: shortHash(stripQuery(st.url)), reason: 'media-changed', fetchSeq: st.seq, mediaSeq });
    else if (st && captureFeature().state === 'on') acceptSubtitle(st.url, st.text, st.dl);
    refresh();
  }

  // ---- 5) 找播放器與影片 ----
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
      // 控制列出現／消失、原生字幕節點增減：合併到下一個畫格再檢查一次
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
      callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：開播放器時再查一次新版（外層自己節流）
      ensureTranslating(false);
    }
    else {
      // 關播放器：取消還在等的對照表請求並重設成還沒要過（一段都還沒送，再開時重要一次不違反「一次播放一份」）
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

  // 告訴外面播放器開了／關了；記下最後一次說的，收尾時要用
  function reportPlayerOpen(open) {
    if (typeof onPlayerOpenChange !== 'function') return;
    reportedOpen = open;
    try { onPlayerOpenChange(open); } catch (_) { /* 網頁翻譯那邊的問題不影響字幕 */ }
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
      try { el.removeEventListener(type, fn); } catch (_) { /* 忽略 */ }
    }
    videoListeners = [];
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
  }

  // <video> 是沿用的：真的換成另一個元素才重掛監聽
  function attachVideo(v) {
    detachVideoListeners();
    stopRaf();
    video = v;
    const replaced = !!v && lastVideo !== null && v !== lastVideo;
    diag('video', { found: !!v, replaced });
    if (!v) { refresh(); return; }
    if (v !== lastVideo) emptiedArmed = true;   // 換成另一個元素：它的第一個 emptied 要算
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

  // 影片來源換了＝舊字幕作廢（監聽都留著）。換來源時 emptied 連發兩次、新字幕在兩次之間就開始下載：
  // 只有 loadstart 之後的第一個算（計畫 4.2、4.10）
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

  // 跳轉診斷：只有數字、布林與固定的狀態名（分辨 Prime 自發跳轉和使用者拖進度條用）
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

  // ---- 6) 字幕層 ----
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
    subDrag.attach(shadow);   // 字幕框（只有它）收滑鼠；讀這個網站存的位置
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
    if (host) subDrag.detach(reason);   // 拖曳中字幕層被拿掉：當成取消、不寫入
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
      try { h.remove(); } catch (_) { /* 忽略 */ }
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
    // 被頁面拔掉、或容器換了：先拿掉隱藏樣式再重掛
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
    const controls = !!player.querySelector(SEL_CONTROLS_TITLE);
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
    liftNow = controls ? controlsLiftPx(lay) : null;   // 拖過的位置也要避開控制列（不放進 layout 的鍵：沒拖過時行為不變）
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

  // 播放器的字幕開關：只能看原生字幕節點（被我們藏了仍在 DOM）。跳轉後起點不早於最近一次跳轉；
  // 跳轉時掛著的節點是舊位置的，不算看到過
  function markNativeAnchor(seek) {
    if (!video) return;
    const rawT = Number(video.currentTime) * 1000;
    if (Number.isFinite(rawT)) {
      S.nativeAnchorMs = rawT;
      S.nativeMiss = null;
      S.nativeStaleKey = seek && player ? nativeNodeKey(player.querySelector(SEL_NATIVE_TEXT)) : '';
    }
  }

  // 節點身分＋內容雜湊；內文不保留
  function nativeNodeKey(el) {
    if (!el) return '';
    let id = nativeNodeIds.get(el);
    if (id === undefined) {
      id = ++nativeNodeSeq;
      nativeNodeIds.set(el, id);
    }
    return `${id}|${shortHash(String(el.textContent || ''))}`;
  }

  // ---- 自動對齊（步驟 1、修訂 2）：只在「新字幕剛出現」那一刻取一筆樣本 ----
  // 跳轉不結束「對齊中」：點進度條越過廣告標記時，播放器先播廣告、廣告一結束才跳到點的位置（真機）
  function resetAlignSamples() {
    S.alignSamples = [];
    S.alignSkip = true;
    S.alignLastKey = player ? nativeNodeKey(player.querySelector(SEL_NATIVE_TEXT)) : '';
  }

  function clearAlignAnchor() {
    alignAnchor = null;
    alignAnchorProv = false;
  }

  // 片中廣告跳轉後的錨（plans/yakuru-prime-ad-anchor.md）：不可信期間，這句在整份字幕檔的位置都落在窗口內且一致 → 先暫定顯示；
  // 窗口暫定期間下一句一處都對不上目前偏移 → 推翻（藏回、還原廣告前的偏移、不再用窗口、丟掉暫定期間的樣本），這句當第一筆進現行的 3 句確認。
  // 回 true＝這句已處理（暫定），呼叫端不再走 alignStep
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
      // 暫定期間的樣本丟掉：它們和還原的舊偏移可能都「接近」，留著會讓推翻那一拍就被確認。只留推翻的這句（呼叫端接著交給 alignStep）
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
    // 回退點：廣告開始時已是暫定（連播廣告、或源自片頭廣告的 none）→ 保留最早那個；否則是廣告前確認過的偏移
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
    if (prev === null || key === prev || key === '') return;   // 第一次只當基準；節點拿掉不算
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
    if (cands.length === 0) return;   // 對不到字幕檔：不取樣（譯文照舊用最後偏移，修訂 1）
    if (observeAnchor(cands, rawT, text)) return;
    const prevAuto = alignAutoSeq === mediaSeq ? alignAuto : null;
    const prevState = alignStateNow();
    const wasAligning = S.aligning;
    const r = alignStep({ samples: S.alignSamples, autoMs: prevAuto }, cands);
    S.alignSamples = r.samples;
    const before = r.changed ? currentChunk() : 0;
    if (r.confirmed) {
      // 樣本確認了目前（或新的）偏移。這支影片第一次確認且偏移沒變（0 偏移）：清掉上一支影片留下的值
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
      // 廣告後的暫定／不可信偏移被樣本證實（沒有一般正片第一次確認 0 偏移的雜訊）
      if (r.confirmed && (wasAligning || prevState === 'provisional' || prevState === 'untrusted')) {
        diag('align', { gen: S.gen, autoMs: autoMs(), from: prevAuto, why: 'verify', source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) });
      }
      return;
    }
    alignAuto = r.autoMs;
    // 時間基準變了：缺失判定重新起算
    S.nativeMiss = null;
    S.nativeAnchorMs = rawT;
    diag('align', { gen: S.gen, autoMs: r.autoMs, from: prevAuto, why: r.why, source: 'sample', samples: r.samples.length, tMs: Math.round(rawT) });
    recheckChunk(before);
  }

  // 廣告（步驟 2、修訂 1；plans/imt-lite-subtitle-ad-offset.md）：只看真機確認的廣告倒數；消失即退出、清樣本、進「對齊中」。
  // 播放時間把廣告算進去：廣告前後都在同一個影片來源、中間沒跳轉、長度合理 → 先用「舊偏移（沒有就 0）＋廣告長」當暫定偏移，
  // 照舊等 3 句樣本確認、微調或推翻。原本有偏移但這次廣告長度不可信 → untrusted（藏譯文、露出原生字幕到樣本確認）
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
    // 播放器關了、或廣告屬於上一個影片來源：不動偏移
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
        // 連播廣告（暫定接暫定）沿用最早那次的還原點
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
    // 沒有基準（含 base none 卻跳轉過／長度不合理）：照舊用目前偏移，不藏譯文
    if (res.base !== 'confirmed' && res.base !== 'provisional') return;
    alignAutoSeq = mediaSeq;
    alignState = 'untrusted';
    // 廣告期間跳轉過：跳轉包在廣告前後的播放時間差裡 → 用窗口，樣本落在裡面就先暫定（observeAnchor）
    alignAnchor = win ? { ...win, prev: res.base } : null;
  }

  // 跳轉：廣告中 → 這段廣告長度不能用；暫定偏移還沒被樣本確認 → 撤銷（點進度條越過廣告標記時，
  // 播放器先播廣告、廣告結束後才跳，seeking 可能在廣告結束的下一拍才來）
  // type：'seeking'｜'seeked'。廣告結束後的新 seeking 清掉還沒用的錨（只有 seeked 不清：可能只是廣告期間那次跳轉的收尾）；
  // 已經用窗口暫定時任何跳轉都照暫定撤銷處理、錨一起清掉
  function noteSeekForAlign(type) {
    if (adOn) {
      if (adTrack) adTrack.seeked = true;
      return;
    }
    if (type === 'seeking') alignAnchor = null;
    if (alignStateNow() !== 'provisional') return;
    clearAlignAnchor();   // 暫定（含窗口暫定）被跳轉撤銷：錨也不再用
    const from = alignAuto;
    if (alignProvisionalFrom === 'none') {
      // 從 0 起算的暫定（片頭廣告）被撤銷：回到套用前（沒有偏移、照常顯示）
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
    // 「對齊中」最多掛 ALIGN_PENDING_MS（長靜默不一直掛著）；偏移不可信（譯文藏著）時掛到樣本確認
    const ast = alignStateNow();
    if (S.aligning && ast !== 'untrusted' && rawT > S.aligningUntil) {
      S.aligning = false;
      S.nativeAnchorMs = rawT;
    }
    // 廣告中、廣告結束到重新確認前：位置對不準，不累計「有台詞卻沒有原生字幕」。
    // 暫定偏移（舊偏移＋廣告長，位置大致正確）在「對齊中」到期後恢復判斷（使用者關了播放器字幕就永遠等不到樣本）；
    // 不可信偏移不恢復（譯文本來就藏著、位置不可信）。已知限制：這時使用者關掉播放器字幕，標籤會一直是「字幕對齊中…」、不會提示打開字幕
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
    // 跳轉當下沒有節點（''）就不用比；有的話才算 key（每幀的路徑不多做事）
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
      subDrag.abort('hidden');   // 字幕區塊被藏起來（廣告、原生字幕關了、關翻譯…）：拖曳中就取消、不寫入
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

  // 拖曳可停留範圍的診斷（plans/imt-lite-live-caption-ux.md 包 6，D2 a）：每次掛上字幕層、字幕第一次顯示時記一筆容器、畫面、視窗的寬高與
  // 畫面在容器裡的左上（整數），用來確認容器比畫面大多少（有沒有黑邊可以放）。只有數字；範圍、夾限、抬升都不改。
  // 事件名用 pos-area（不放進 layer 事件：layer 的 pos-* 是拖曳控制器的動作紀錄）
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

  // 隱藏原生字幕的樣式：只在我們的字幕區塊實際顯示時存在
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
    subDrag.apply('render');   // 內容換了框的大小就變：重新量、重新夾限（沒拖過時不動）
    diag('render', {
      gen: S.gen,
      ids: active.map((c) => c.id),
      translated: active.map((c) => (typeof S.translations.get(c.id) === 'string' ? 1 : 0)),
      tMs: Math.round(tMs),
    });
  }

  // ---- 7) 提示 ----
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

  // 同一原因一個工作階段最多一次；字幕層還沒掛上（播放器沒開）就先不提示
  function showToastOnce(key, params) {
    if (S.toasts.has(key)) return false;
    if (!showToast(key, params)) return false;
    S.toasts.add(key);
    return true;
  }

  // 微調的提示：原地更新、最後一次按下後 2 秒淡出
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
      try { offsetEl.remove(); } catch (_) { /* 忽略 */ }
      offsetEl = null;
    }
  }

  // 連線類問題的提示：字幕層掛上後補顯示（每個工作階段一次）
  function flushIssueToast() {
    if (!host || feature().state === 'off') return;
    let key = settingsIssue;
    if (!key && S.schedStatus && S.schedStatus.state === 'stopped') key = toastKeyForStatus(S.schedStatus);
    if (key) showToastOnce(key);
  }

  // ---- 常駐狀態標籤（步驟 3、修訂 7、8）：字幕區塊藏著時也顯示（讀設定、等字幕、廣告中）----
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
      // 「字幕對齊中…」是在解釋譯文為什麼藏著：只有偏移不可信（藏譯文、露出原生字幕）時才掛。
      // 暫定偏移（舊偏移＋廣告長、錨定窗口、片頭廣告從 0 起算）譯文照常顯示，再掛標籤只是擋畫面；
      // S.aligning 本身照舊設、照舊清（缺失判定暫停、ALIGN_PENDING_MS 到期都還靠它）
      aligning: S.aligning && alignStateNow() === 'untrusted',
    };
  }

  function updateStatus() {
    if (!statusEl) return;
    const d = statusLabel(statusInput());
    const key = d ? d.key : null;
    // 「字幕已是…」顯示一段時間就收起（整部片都掛著會擋畫面）
    if (key === 'alreadyTarget' && !S.skipNoticeTimer) {
      S.skipNoticeTimer = true;
      const sess = S;
      setTimeout(guard(() => {
        if (S !== sess) return;
        sess.skipNoticeDone = true;
        refresh();
      }, 'skip-notice'), SKIP_NOTICE_MS);
    }
    // 引擎提示：真的顯示出來那一刻才開始計時（被別的狀態擋住時不白白過期），到期收起、這條字幕軌不再出現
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

  // ---- 狀態 → 畫面（唯一的對帳函式；只在有變化時動 DOM）----
  function refresh() {
    if (life.isDead()) return;
    ensureHost();
    updateLayout();
    updateAd();
    updateNative();
    applyOverlay();
    renderNow();
    updateStatus();
    flushIssueToast();
    subDrag.apply('refresh');   // 拖過的位置照版面重算（字幕層大小、控制列）；沒拖過時不動
  }

  // ---- 8) 選單動作（由 registerMenu 呼叫）----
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

  // ---- 9) 收尾 ----
  // teardown('error') 時先顯示錯誤提示（自己的計時器用 try/catch：此時 guard 已停用）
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
        try { el.remove(); } catch (_) { /* 忽略 */ }
      }, ERROR_NOTICE_MS);
    } catch (_) { /* 提示本身出錯也不能再丟例外 */ }
  }

  function onTeardown(reason) {
    diag('teardown', { reason, gen: S.gen });
    if (reason === 'error') showErrorNotice();
    const steps = [
      // 先讓原生字幕恢復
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
      // 收掉後沒人觀察播放器：最後說的是開著就補一次關了，讓懸浮球恢復（寧可蓋在影片上，也不要失去翻譯按鈕）
      () => { if (reportedOpen) reportPlayerOpen(false); },
    ];
    for (const step of steps) {
      try { step(); } catch (e) { diag('error', { where: 'teardown', message: errMsg(e) }); }
    }
    stash = null;
    callHost(loaderHost, 'onRuntimeTeardown', reason);   // 載入器：覆蓋版執行中崩潰的計數（內建版時不做事）
  }

  // ---- 10) 啟動 ----
  // 字幕可拖曳（plans/imt-lite-subtitle-drag.md 包 3）：open shadow 從外面看得到裡面，路徑要有宿主＋.cue（提示可以點，按在提示上不算）。
  // 可停留範圍＝容器（含黑邊，D2 a），比例相對它（R3）；控制列出現時抬到控制列上方（拖曳中不抬）。不包在 guard 裡：出錯只停用拖曳，不收尾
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
    listen(document, 'keydown', onKeyDown, true);   // Alt＋逗號／句點微調（播放器可能攔下事件，用捕獲階段）
    listen(document, 'keypress', onOffsetKeyTail, true);   // 同一次按鍵的後兩個事件也不給播放器
    listen(document, 'keyup', onOffsetKeyTail, true);
    listen(window, 'blur', onKeyBlur);
    docObs = new MutationObserver(guard(scheduleScan, 'dom-observer'));
    docObs.observe(document, { childList: true, subtree: true });
    if (document.readyState !== 'loading') scanDom();
    scheduleScan();
    loadSettings('start');
  }, 'init')();

  // 啟動成功＝fetch 換成了（頁面本來沒有 fetch 也算）且生命週期還活著；都是同步完成，可以同步回報
  const started = (fetchHooked || hookError === 'fetch-missing') && !life.isDead();
  return { toggle, notify, credentialChanged, isDead: () => life.isDead(), started };
}

// ===========================================================================
// 直播字幕（Twitch／YouTube 直播頁手動開啟 → 播放器音訊送本機辨識翻譯 → 字幕疊在播放器上；plans/imt-lite-m8-twitch.md 第 4 批、
// 修訂 10–14；plans/imt-lite-m8-youtube.md）
// ===========================================================================
// 只在 twitch.tv 與 www.youtube.com 啟動，閒置只聽快捷鍵與 pagehide（YouTube 另聽換頁事件）。請求一次一筆：/stop 插隊、上傳後必接一次取件、
// 閒時每 400 ms 取件。停止／換台／離開／暫停／廣告一律清乾淨（作廢、斷開節點、關 AudioContext、停音軌、拿掉字幕層、送 /stop）。
// 診斷不印文字、音訊、通行碼。跟網站有關的部分在 site（Twitch／YouTube 兩組介面）；一般影片模式與網站無關（Twitch 錄影與精華片段也走它）。

const LIVE_HOST_ID = 'yakuru-live';
// 預設位置：字幕區塊底邊在字幕層高度的 12%，但至少離底 LIVE_SAFE_BOTTOM_PX（字幕框會收滑鼠，壓在進度條上就會擋住它；
// plans/imt-lite-subtitle-drag.md D1 a）。字幕層高約 467px 以上時 12% 已高於下限，位置和以前一樣。
// 字幕層掛在哪（plans/imt-lite-live-caption-ux.md 設計 A）：note＝沒有影片、只顯示提示（body、fixed 蓋滿）；page＝有影片、不是全螢幕
// （documentElement、fixed、跟著影片可見矩形，字幕框可以拖到整個視窗）；player＝全螢幕（播放器盒子裡，字幕框可以拖到整個播放器含黑邊）
const LIVE_STACK_BOTTOM_PCT = 12;
const LIVE_STACK_BOTTOM = `max(${LIVE_STACK_BOTTOM_PCT}%, ${LIVE_SAFE_BOTTOM_PX}px)`;
const LIVE_PLAYER_SEL = '[data-a-target="video-player"]';   // 主播放器（以真機為準）
const LIVE_BADGE_SEL = '.tw-channel-status-text-indicator,[data-a-target="player-overlay-live-indicator"]';   // 直播標記（以真機為準）
const LIVE_TAG_SEL = '#live-channel-stream-information a[href^="/directory/all/tags/"]';   // 目前頻道的標籤（修訂 3；以真機為準）
// YouTube（以真機為準；改版只改這裡）
const YT_PLAYER_SEL = '#movie_player';
const YT_VIDEO_SEL = 'video.html5-main-video';
const YT_BADGE_SEL = '.ytp-live-badge';
const YT_AD_CLASS = 'ad-showing';
const YT_PAGE_SEL = 'ytd-watch-flexy[video-id]';
const YT_NAV_EVENT = 'yt-navigate-finish';
// 一般影片要聽的 video 事件（真機：拖曳只發 seeking → waiting → seeked → canplay → playing，沒有 pause／emptied；跳轉以連續性檢查為主、事件為輔）
const VOD_EVENTS = Object.freeze(['pause', 'ended', 'emptied', 'seeking', 'seeked', 'playing', 'ratechange', 'timeupdate']);

function startLive(diag, loaderHost) {
  const yt = location.hostname === 'www.youtube.com';
  const tw = !yt && /(?:^|\.)twitch\.tv$/.test(location.hostname);
  // 其他網站（plans/yakuru-asr-any-site.md）：通用介面、晚啟動。Prime Video 有自己的字幕翻譯、而且影片有版權保護讀不到聲音；
  // 設定頁與框架裡本來就不啟動（startBrowser 已擋，這裡再守一次：框架裡的影片要另做跨框架開關）
  const gen = !yt && !tw;
  if (gen && (isPrimeVideoPage(location.href) || isSettingsPage(location.href) || window.top !== window.self)) return null;
  const sendXhr = makeParallelXhr(GM_xmlhttpRequest);
  const noProto = () => Object.create(null);
  const win = window;
  const doc = document;
  const stored = (k, d) => { try { return GM_getValue(k, d); } catch (_) { return d; } };
  const mk = (tag, cls, parent) => { const e = doc.createElement(tag); if (cls) e.className = cls; return parent ? parent.appendChild(e) : e; };
  let view = liveCacheView(stored(SETTINGS_CACHE_KEY, ''));
  let dead = false;
  let on = false;          // 使用者的開關（暫停、播放器重綁時保留）
  let run = null;          // 進行中的一次（作廢＝換掉這個物件）
  let autos = 0;           // 重綁的自動重開次數
  let note = '';
  let hostEl = null;
  let stackEl = null;
  let toastEl = null;
  let noteTimer = null;
  // 引擎提示（plans/yakuru-engine-hint.md）：左上角另一個標籤，和上方正中每輪被重寫的提示格分開。
  // engArmed＝使用者親手開了、還沒提示過（自動重開不重新武裝）；engTok＝每次顯示／收起加一，計時器回呼比對它（舊會話的計時器不動新提示）
  let statusEl = null;
  let engArmed = false;
  let engTimer = null;
  let engTok = 0;
  let resume = null;
  let fitObs = null;
  let hostMode = '';       // 字幕層掛在哪：''（沒有字幕層）｜note｜page｜player
  let loggedMode = '';     // 診斷記過的掛法（變了才記）
  let frameLogged = false; // 這次掛上（或換掛法）之後記過 frame 診斷了
  let clipArea = null;     // page 模式字幕層的裁切區（捲動容器可見區∩視窗，視窗座標）；沒有捲動容器、player 模式為 null
  let hostVideo = null;    // 字幕層跟著的 <video>（捲動、縮放視窗、進出全螢幕時重新定位用）
  let trackOn = false;     // page 模式的捲動／縮放視窗監聽掛著
  let placeQueued = false; // 已排了下一個畫面重新定位（多次捲動合併成一次）
  let adTimer = null;
  let subDrag = null;      // 字幕拖曳控制器（arm() 才建：它一建就在視窗上掛滑鼠監聽，其他網站要等有影片播放）
  let held = '';           // 暫停／廣告暫停中綁定的身分（換頁離開就取消待恢復，Codex#2）
  const tagLangs = noProto();   // 頻道 → 讀到過的語言清單（劇院模式讀不到標籤時沿用；換台不沿用別台的）
  // 一般影片（YouTube、Twitch 錄影／精華片段；plans/imt-lite-vod-speech.md、plans/yakuru-twitch-vod.md）：字幕庫在控制器層（不跟 run 一起丟；關掉再開、會話重開都沿用），換片、換目標語言才丟
  let vodStore = null;     // { id, lang, cues, done（已定案範圍）, n }
  let segNo = 0;           // 段號：整個頁面存活期間單調遞增（每次開始擷取一段加一）
  let fastNoted = '';      // 已提示過「倍速較快」的影片 ID（每部影片一次）

  // 頻道標籤（文字與網址末段）→ 語言代碼；讀不到就沿用這個頻道讀到過的（只有 Twitch）
  function readLangs(x) {
    const tags = [];
    for (const a of doc.querySelectorAll(LIVE_TAG_SEL)) {
      tags.push(a.textContent);
      try { tags.push(decodeURIComponent(a.getAttribute('href').split('/').pop())); } catch (_) { /* 忽略 */ }
    }
    const l = liveLangsOf(tags);
    if (l.length) tagLangs[x.id] = l;
    x.langs = tagLangs[x.id] || [];
    if (x.langs.length) diag('live-langs', { langs: x.langs });
  }

  // 網站介面：id＝身分（Twitch 頻道、錄影 twitch:v:<數字>、精華片段 twitch:clip:<slug>／YouTube 影片 ID；'' ＝不是可用的頁）、sel＝主播放器、
  // probe＝主 video 與直播／一般影片特徵、still＝進行中還算直播、ad＝廣告中、can＝懸浮球面板與選單要不要顯示「直播字幕」、
  // vodPage＝網址就是影片頁（Twitch 錄影／精華片段；模式看網址、不看直播標記）、noKey＝這裡開不起來時的提示
  const shown = (el) => !!el && (typeof el.checkVisibility !== 'function' || el.checkVisibility());
  const ytPlayer = () => doc.querySelector(YT_PLAYER_SEL);
  // getVideoData 是頁面加在播放器上的方法：腳本跑在隔離環境時拿不到（回 ''），改看網址與頁面標記
  const ytVid = () => {
    const p = ytPlayer();
    try { const v = p && typeof p.getVideoData === 'function' ? (p.getVideoData() || {}).video_id : ''; return /^[\w-]{11}$/.test(v) ? v : ''; } catch (_) { return ''; }
  };
  // 通用介面挑影片：只找最上層文件本身的 <video>（不進 shadow root、不進框架）。合格＝畫面上的大小至少 LIVE_GEN_MIN_AREA
  // （Kick 頁上另有一支 0×0 的跨來源小影片、縮圖預覽也小）；大小用元素本身的框、不扣掉捲出視窗的部分——
  // 自動播放的影片在下面、使用者捲過去時不會再有 playing 事件，要算進去。排序：正在播放的優先 → 視窗裡看得到的面積 → 整個面積。
  // genPin＝這次（含暫停等恢復中）綁定的影片：還在頁面上就一直用它，不因為頁上別支影片開始播放、或它被縮成小視窗就換掉；
  // 使用者親手關掉（開關變回關）時放開，下次開啟重新挑
  let armed = false;       // 選單與面板那一列可以出現了（YouTube、Twitch 一啟動就是；其他網站等第一支合格的影片播放）
  let genPin = null;
  const genPlaying = (v) => !!v && !v.paused && !v.ended;
  // 看得到：連 visibility:hidden 與 opacity:0 一起看（藏起來、在播、框很大的影片不能贏過使用者在看的那支）。
  // 不認得這兩個選項的舊瀏覽器會忽略它們，等於以前的 checkVisibility()；沒有 checkVisibility 照舊算看得到
  const genShown = (v) => {
    if (typeof v.checkVisibility !== 'function') return true;
    try { return v.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); } catch (_) { return v.checkVisibility(); }
  };
  // 一般影片的字幕庫要對到「這個元素這一次載入的內容」：元素編號＋載入次數（arm() 後在 document 捕獲階段數，字幕關著時網站原地換內容也算得到）。
  // 載入次數：emptied／loadedmetadata 各加一；長度從記下的值變了至少 LIVE_GEN_DUR_JUMP_S、或從有限值變成無限大／NaN 也加一
  // （同一個 MediaSource 裡換內容不發前兩個事件，只看得到長度改變；長度完全一樣又沒有事件的換內容分不出來）
  const genTags = new WeakMap();
  const genLoads = new WeakMap();
  const genDurs = new WeakMap();   // 元素 → 記下的長度（比對 durationchange 用）
  let genTagN = 0;
  const genDurJump = (from, to) => Number.isFinite(from) && (!Number.isFinite(to) || Math.abs(to - from) >= LIVE_GEN_DUR_JUMP_S);
  const genLoaded = (e) => {
    const v = e && e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    const d = v.duration;
    if (e.type === 'durationchange') {
      const from = genDurs.get(v);
      if (Number.isFinite(from) && !genDurJump(from, d)) return;   // 小修正不算；還沒記過（載入中 NaN → 長度）只記下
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
  // 診斷用：影片來源的協定（blob／https／http／data／none），不記來源本身
  const genProto = (v) => { const m = /^([a-z][a-z0-9+.-]*):/i.exec(v ? String(v.currentSrc || v.src || '') : ''); return m ? m[1].toLowerCase() : 'none'; };
  // 通用介面的 captureStream 丟錯 → 提示哪一句：版權保護（NotSupportedError）、影片來自別的網域（SecurityError）、其他照舊
  const genNoAudioKey = (e) => {
    const n = e && e.name;
    return n === 'NotSupportedError' ? 'liveDrm' : n === 'SecurityError' ? 'liveCrossOrigin' : 'liveNoAudio';
  };
  const site = yt ? {
    sel: YT_PLAYER_SEL,
    // bound＝已綁定的會話在比對
    id(bound) {
      const pg = doc.querySelector(YT_PAGE_SEL);
      return youtubeIdOf(youtubeRouteOf(location.href), ytVid(), pg && pg.getAttribute('video-id'), site.ad(), bound);
    },
    ad: () => { const p = ytPlayer(); return !!p && p.classList.contains(YT_AD_CLASS); },
    // 暫停擷取：廣告中，或網址有 ID 的會話、播放器（拿得到時）回報別支＝廣告前後的轉場（Codex#1）
    hold(id) {
      const r = youtubeRouteOf(location.href);
      const v = ytVid();
      return site.ad() || (!!r && !!r.id && !!v && v !== id);
    },
    // 直播（修訂 4）＝直播標記看得到（不看 disabled：直播邊緣與往回看都算）；媒體就緒（readyState ≥ 2）另外等；不看 duration（DVR 是有限值）
    // 一般影片（vod）＝有主 video、已就緒、直播標記看不到、不在廣告中、duration 是有限正數（含直播結束後的回放）
    probe() {
      const p = ytPlayer();
      const video = p ? p.querySelector(YT_VIDEO_SEL) : null;
      const f = { badge: shown(p && p.querySelector(YT_BADGE_SEL)), ready: !!video && video.readyState >= 2, ended: !!video && video.ended,
        duration: video ? video.duration : NaN, ad: site.ad(), gvd: !!p && typeof p.getVideoData === 'function' };
      f.vod = !!video && f.ready && !f.badge && !f.ad && Number.isFinite(f.duration) && f.duration > 0;
      return { video, f, live: !!video && f.badge && !f.ended, vod: f.vod };
    },
    // 直播結束：影片 ended，或直播標記消失持續 3 秒（廣告中不算）
    still(p, x) {
      if (p.f.badge || p.f.ad) { clearTimeout(x.gone); x.gone = null; }
      else if (!x.gone) {
        x.gone = setTimeout(g(() => {   // 到期時重新看（Codex#3）：廣告或轉場 → 走暫停恢復；標記回來了就不關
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
    // 廣告（包 5，未驗證）：錄影的廣告是不是同一個 <video> 不知道，不猜 DOM 標記（猜錯字幕會永遠不出）；靠一般影片模式的時間連續性與事件處理
    ad: () => false,
    hold: () => false,
    // 頻道頁：直播＝twitchIsLive（媒體 readyState ≥ 1）。錄影／精華片段頁（plans/yakuru-twitch-vod.md 包 2）：一般影片＝有主 video、
    // 已就緒（readyState ≥ 2）、duration 是有限正數；頻道正在直播時錄影頁上也找得到直播標記（實測）→ 錄影／片段頁一律不算直播、頻道頁一律不算一般影片
    probe() {
      const p = doc.querySelector(LIVE_PLAYER_SEL);
      const video = p ? p.querySelector('video') : null;
      const vodPage = site.vodPage();
      const f = { badge: !!doc.querySelector(LIVE_BADGE_SEL), ready: !!video && video.readyState >= (vodPage ? 2 : 1), ended: !!video && video.ended,
        duration: video ? video.duration : NaN, vodPage };
      f.vod = vodPage && !!video && f.ready && Number.isFinite(f.duration) && f.duration > 0;
      return { video, f, live: !vodPage && !!video && twitchIsLive(f), vod: f.vod };
    },
    still: (p) => twitchIsLive({ ...p.f, badge: true }),   // 進行中只看影片本身（直播標記可能被藏起來）
    can: () => !!twitchRouteOf(location.href),
    vodPage: () => { const r = twitchRouteOf(location.href); return !!r && r.kind !== 'channel'; },
    noKey: () => (site.vodPage() ? 'vodNoPlayer' : 'liveNotLive'),
    tags: true,
  } : {
    // 通用介面（其他網站）：沒有播放器選擇器、廣告、直播標記、頻道語言；只看 <video> 本身。
    // id＝整個網址（沒有合格的影片＝''）；只放記憶體比對，診斷只記短雜湊。同一個網址裡換內容不靠 id，看綁定的影片自己的事件：
    // 一般影片＝emptied／loadedmetadata 一律當成換片（停止、字幕庫不沿用；字幕庫另外對到元素與載入次數，見 genStoreKey）；
    // 直播＝當成播放器重新接上媒體源（hls.js 之類會換 blob 網址），走重綁、字幕接回來
    sel: '',
    id() { return site.probe().video ? location.href : ''; },
    ad: () => false,
    hold: () => false,
    // 直播＝duration 無限大；一般影片＝有限正數；還讀不到（NaN）或還沒有畫面＝沒就緒（capture 照「影片還沒就緒」等）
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
        try { off('error'); } catch (_) { /* 忽略 */ }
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

  // 字幕層：一個 closed shadow root，掛法見 LIVE_HOST_ID 旁的說明。video 是 null＝沒有播放器（YouTube 首頁等），只顯示提示。
  // note 和其他兩種互換時重建；page 和 player 互換（進出全螢幕）只搬位置（shadow 內容、存的位置都不變）
  // 通用介面：全螢幕元素包著影片才算 player（掛進全螢幕元素）；全螢幕的是 <video> 本身（網站用瀏覽器內建控制列）時字幕進不去，
  // 照 page 掛（已知限制）；全螢幕元素不包影片也照 page
  const genFull = (video) => {
    const fs = doc.fullscreenElement;
    if (!fs || fs === video) return null;
    for (let n = video.parentNode; n; n = n.parentNode) if (n === fs) return fs;
    return null;
  };
  const modeOf = (video) => (!video ? 'note' : ((gen ? genFull(video) : doc.fullscreenElement) ? 'player' : 'page'));
  const playerOf = (video) => (gen ? genFull(video) || video.parentNode : video.closest(site.sel) || video.parentNode);
  const viewW = () => finiteOr(doc.documentElement.clientWidth, 0) || finiteOr(win.innerWidth, 0);   // 不含捲軸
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
      // overflow 不裁切：字幕框可以放到影片外（可停留範圍由拖曳的夾限管，不靠裁切）
      setImportant(h, { position: 'absolute', inset: '0', display: 'block', overflow: 'visible', 'pointer-events': 'none', 'z-index': '2147483640' });
      const root = h.attachShadow({ mode: 'closed' });
      mk('style', '', root).textContent = `${LAYER_CSS}\n.off{display:none !important;}.toast{pointer-events:none;cursor:auto;}\n${LIVE_INTERIM_CSS}`;
      const wrap = mk('div', 'root', root);
      statusEl = mk('div', 'status', wrap);   // 引擎提示（左上角）
      toastEl = mk('div', 'toast off', mk('div', 'toasts', wrap));
      stackEl = mk('div', 'stack', wrap);
      stackEl.style.setProperty('bottom', LIVE_STACK_BOTTOM);
      hostEl = h;
      frameLogged = false;
      subDrag.attach(root);   // 字幕框（只有它）收滑鼠；讀這個網站存的位置
    }
    if (hostMode && hostMode !== want) { subDrag.abort('mode'); frameLogged = false; }   // 拖曳中搬宿主會失去指標抓取：當成取消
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

  // page 模式才需要：影片在頁面上捲動、視窗縮放時字幕層（fixed）要跟著重新定位。捲動用 doc 的捕獲階段（Twitch 在內層容器捲動，
  // scroll 不冒泡但捕獲收得到）；多次合併成下一個畫面一次。每次 render 照舊先 place，站方移動播放器但沒發這些事件時最晚下一次取件修正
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

  // 會裁切 el 的祖先（overflow 非 visible，分軸；全螢幕元素以上不算），由內往外；scroll＝捲動容器（任一軸 overflow auto／scroll）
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
  // 錨點用的裁切：只到最近的捲動容器為止（不含它與更外層）。捲動容器裁掉影片是「影片被捲走」（Twitch 的主內容在內層捲動容器裡），
  // 不是影片變小——算進去的話往下捲錨點會變矮，存的比例換算出的字幕位置跟著縮到影片上。可見性（藏不藏）另外用全部裁切
  const anchorClips = (clips) => { const i = clips.findIndex((c) => c.scroll); return i < 0 ? clips : clips.slice(0, i); };

  // 播放器盒子畫面上的範圍（視窗座標；和裁切它的祖先取交集，到最近的捲動容器為止，同錨點）：控制列帶的位置、全螢幕時的可停留範圍；量不到回 null
  function playerRect() {
    const v = hostVideo;
    if (!v || !v.isConnected) return null;
    const p = playerOf(v);
    return p && p.nodeType === 1 ? liveClipRect(p.getBoundingClientRect(), anchorClips(clipsOf(p))) : null;
  }

  // 字幕層＝影片與裁切祖先的交集（字幕的錨點；預設的 bottom 12% 照它的高度）。page：fixed、視窗座標，影片看得到的部分
  // （∩全部裁切∩視窗）不到錨點的 LIVE_MIN_VISIBLE_RATIO 就藏起來（捲回來超過就再顯示，存的位置不動）；player：absolute、
  // 相對播放器盒子，算不出就整個播放器。影片元素被站方拿掉（page 模式的宿主不會跟著被拔掉）→ 藏起來，等新影片接上
  function place(video) {
    const h = hostEl;
    if (!h || hostMode === 'note') return;
    const hide = () => setImportant(h, { visibility: 'hidden' });
    if (!video.isConnected) { hide(); return; }
    // 錨點只取到最近的捲動容器為止的裁切（影片被捲走一半時錨點不變矮）；藏不藏用全部裁切＋視窗（看得到的不到錨點的 1/4 就藏，
    // 在捲動容器裡大半捲出去也算）。藏起來只設 visibility：不換算、不重新夾限，存的位置不動
    const vr = video.getBoundingClientRect();
    const all = clipsOf(video);
    const c = liveClipRect(vr, anchorClips(all));
    const px = (v) => `${Math.round(v)}px`;
    if (hostMode === 'page') {
      const seen = c && liveClipRect(vr, all);
      if (!c || !seen || liveVisibleRatio(seen, c, viewW(), viewH()) < LIVE_MIN_VISIBLE_RATIO) { hide(); return; }
      setImportant(h, { visibility: 'visible', inset: 'auto', top: px(c.top), left: px(c.left), width: px(c.right - c.left), height: px(c.bottom - c.top) });
      // 宿主是 fixed、掛在最外層，不會被影片所在的捲動容器裁：字幕超出「捲動容器（與更外層裁切）的可見區∩視窗」的部分自己裁掉
      // （Twitch 往下捲時經過頂部導覽列那段不畫）。字幕可能在錨點框外，所以用 polygon（座標相對宿主左上角，可以是負的、超出框）
      const outer = all.slice(anchorClips(all).length);
      const r = outer.length ? liveClipRect({ left: 0, top: 0, right: viewW(), bottom: viewH() }, outer) : null;
      clipArea = r;   // 可停留範圍也用它（拖到裁切區外放開會存下看不見、點不到的位置）
      if (r) {
        const x = (v) => px(v - Math.round(c.left));
        const y = (v) => px(v - Math.round(c.top));
        setImportant(h, { 'clip-path': `polygon(${x(r.left)} ${y(r.top)}, ${x(r.right)} ${y(r.top)}, ${x(r.right)} ${y(r.bottom)}, ${x(r.left)} ${y(r.bottom)})` });
      } else h.style.removeProperty('clip-path');
    } else {
      clipArea = null;
      h.style.removeProperty('clip-path');   // player 模式（全螢幕）不裁
      const op = h.offsetParent || h.parentNode;
      if (!op) return;
      const b = op.getBoundingClientRect();
      const t = b.top + (op.clientTop || 0);
      const l = b.left + (op.clientLeft || 0);
      setImportant(h, c ? { visibility: 'visible', inset: 'auto', top: px(c.top - t), left: px(c.left - l), width: px(c.right - c.left), height: px(c.bottom - c.top) }
        : { visibility: 'visible', inset: '0', width: 'auto', height: 'auto' });
    }
    if (!frameLogged && c) {
      // 真機確認用（YouTube 的黑邊在不在影片元素裡、播放器盒子多大）：只有寬高的整數
      frameLogged = true;
      const p = playerRect();
      diag('live-subpos', { action: 'frame', fw: Math.round(c.right - c.left), fh: Math.round(c.bottom - c.top),
        pw: p ? Math.round(p.right - p.left) : null, ph: p ? Math.round(p.bottom - p.top) : null });
    }
    subDrag.apply('place');   // 字幕層大小、位置變了：存的位置照比例換算、重新夾限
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

  // 收起引擎提示並取消它的計時器（停止的每一條路、新會話開始、字幕層拆掉都走這裡）
  function hideEngineHint() {
    engTok += 1;
    clearTimeout(engTimer);
    engTimer = null;
    if (statusEl) { statusEl.classList.remove('on'); statusEl.textContent = ''; }
  }

  // 顯示「直播字幕：Google 翻譯」這類提示 ENGINE_HINT_MS 後收起；字型與 lang 照 toast() 的寫法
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

  // 進出全螢幕：重新判斷掛法、搬宿主、重綁觀察對象、重新定位（沒有字幕層或只是提示時不理）；監聽在 arm() 掛
  const onFullscreen = g(() => { if (hostEl && hostMode !== 'note' && hostVideo) mount(hostVideo); }, 'live-fullscreen');

  function toast(key) {
    if (!toastEl) return;
    // 宿主是 all:initial：不設字型會用瀏覽器預設（襯線字）。和字幕行同一套：介面語言的 lang 與字型
    const lang = pickUiLang(view.uiLang || stored('uiLang', ''), navigatorLang());
    const tag = langTagFor(lang);
    toastEl.setAttribute('lang', tag);
    toastEl.style.setProperty('font-family', fontFamilyFor(tag));
    toastEl.textContent = key ? t(key, lang) : '';
    toastEl.className = key ? 'toast' : 'toast off';
  }

  function render(x) {
    // 掛法或影片變了（進出全螢幕沒收到事件、影片被換掉）就重新掛；否則只重新定位
    if (!hostEl || !hostEl.isConnected || hostVideo !== x.video || hostMode !== modeOf(x.video)) mount(x.video);
    else place(x.video);
    const w = finiteOr(hostEl.getBoundingClientRect().width, 0);
    // 外觀照影片字幕分頁（subtitles.translation／source）：字級、字色、底色透明度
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
    // 一般影片照影片時間顯示（ALIGN）：字幕庫裡 start ≤ 現在 < end＋2 秒的句子；其他（直播、一般影片第一次聽的跟播）照到達顯示
    // 一般影片在廣告中（同一個 <video> 播廣告、時間從 0 起算）：只顯示「廣告中」提示，跟播與照時間都不畫
    const adOn = vodKeeps(x) && site.hold(x.id);
    if (adOn) subDrag.abort('ad');   // 字幕被廣告藏掉：拖曳到這裡就算取消、不存（字幕行只是過期或照時間沒有句子則照常拖）
    const lines = adOn ? [] : x.view === 'align' ? vodAlignLines(x) : x.lines;
    for (const l of lines) {
      const cue = mk('div', 'cue', stackEl);
      // 原文小字照「閱讀方式」：僅顯示譯文不畫；譯文還沒回來的句子本來就不在 lines 裡（liveLinesAfter 只收有譯文的）
      if (view.displayMode !== 'translation' && l.src) line(cue, l.src, langTagFor(l.lang), so.fontPercent, so);
      line(cue, l.dst, langTagFor(view.targetLang), tr.fontPercent, tr);
    }
    // 暫定字幕：定稿下方另一列（不算進顯示行數、不擠掉定稿；沒有暫定時不佔高度）。固定一列：有暫定譯文用譯文、沒有用原文
    // （Claude 引擎、翻譯中、已是目標語言；「僅顯示譯文」也照樣顯示原文），太長只留結尾
    // 一般影片：只在跟播而且正在擷取時畫，而且要是目前這一段的語段（修訂 1 的 R3）
    const it = !adOn && vodInterimOk(x) ? x.ist && x.ist.it : null;
    if (it) {
      const cue = mk('div', 'cue interim', stackEl);
      const ipct = (tr.fontPercent * LIVE_INTERIM_FONT_PCT) / 100;
      const px = Math.max(14, subtitleFontPx(w, ipct));
      line(cue, liveTailFit(it.dst || it.src, (w * 0.92) / px - 1), langTagFor(it.dst ? view.targetLang : it.lang), ipct, it.dst ? tr : so);
    }
    stackEl.className = lines.length || it ? 'stack on' : 'stack';
    subDrag.apply('render');   // 內容換了框的大小就變：重新量、重新夾限（拖曳中用拖曳的位置）
    // 引擎提示（H2）：照時間顯示畫出字幕庫的句子（關掉再開、拖回已翻過的範圍）也算「有譯文的字幕上畫面」，標那一句當時用的引擎
    if (engArmed && run === x && !x.fb && !adOn && vodKeeps(x) && x.view === 'align') {
      const shown = lines.find((l) => l.eng);
      if (shown) showEngineHint(x, shown.eng);
    }
  }

  // 開始：讀設定（每次）→ 確認在直播 → 抓音訊 → /start。sc＝快捷鍵觸發時按的鍵（伺服器設定已改就不啟動）
  function start(trigger, sc, bound) {
    const id = site.id(bound);
    diag('live-toggle', { to: 'on', trigger });
    // 不是可用的直播頁：快捷鍵觸發要符合快取的設定才提示（設成關閉、按了不符的組合不提示）；選單、面板一定提示
    if (!id) return off('note', trigger === 'key' && sc !== liveCacheView(stored(SETTINGS_CACHE_KEY, '')).shortcut ? '' : site.noKey());
    if (!pairedOrigin() || readCredential() === '') return off('note', 'notPaired');
    on = true;
    hideEngineHint();                // 新的一次：舊的提示與計時器先清掉
    if (!bound) engArmed = true;     // 使用者親手開的才提示；自動重開（廣告結束、恢復播放、重綁）沿用原本的狀態
    const x = { id, sid: '', seq: 0, cursor: 0, queue: [], lines: [], next: 'poll', busy: null, timer: null, state: '', cfails: 0, pfails: 0, restarts: 0, drops: 0, ls: [], langs: [], waits: 0, gone: null,
      wantInterim: false, ist: null, uttSeen: noProto(),   // 暫定字幕：設定要不要、暫定的狀態（liveInterimNext）、語段 → 首字上畫面的時間
      tok: null, lp: false,   // 進行中的請求的代號（被取消的請求晚到的回應不理）、它是不是一般影片的長輪詢
      // 一般影片（capture 決定 mode；vodOk＝伺服器回了 mode:'vod'，null＝還沒回）：capturing＝正在擷取一段、seg＝目前（最後）擷取的段號、
      // rollSeg＝跟播畫面收哪一段的句子、view＝roll（跟播）｜align（照影片時間）、jumped＝拖曳過還沒決定畫面、lastT＝上一個回呼結尾的影片時間、
      // segT1／segRate＝這一段擷取到哪裡、用的倍速、pend＝伺服器收下但還沒定案的塊、log＝seq → 塊的影片時間、cutSeg＝要叫伺服器切斷的段號、
      // needStart＝會話不見了、等條件成立才重開、notice＝一次性提示、behindSeg＝已提示過辨識跟不上的段、inAd＝在廣告中
      mode: 'live', vodOk: null, capturing: false, seg: 0, rollSeg: -1, view: 'roll', jumped: false, lastT: null, segT1: 0, segRate: 1,
      pend: [], log: noProto(), cutSeg: null, needStart: false, notice: null, behindSeg: -1, inAd: false, resetSeq: 0 };   // resetSeq：伺服器說辨識程式重啟過，之後才有效的最小 seq
    run = x;
    return req('/api/settings', null, (r) => {
      if (run !== x) return undefined;
      if (site.id(true) !== id) return off('nav');   // 讀設定期間換台／換片：不擷取新的
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok) return off('settings', out.issue);
      view = liveSettingsView(r.json.settings);
      storeSettingsCache(r.json.settings);
      if (!view.known) return off('settings', 'serverOutdated');
      if (!view.enabled || siteDisabled(location.hostname, view.disabledSites)) return off('settings', 'liveOff');
      if (sc && sc !== view.shortcut) return off('settings');
      x.wantInterim = liveWantsInterim(r.json.settings);
      return capture(x);
    });
  }

  function capture(x) {
    const p = site.probe();
    const d = p.f.duration;
    if (!x.waits) {
      const pr = { badge: p.f.badge, ready: p.f.ready, dur: d !== d ? 'nan' : (d === Infinity ? 'inf' : (d > 1e6 ? 'big' : 'finite')), videos: doc.querySelectorAll('video').length, ad: p.f.ad, gvd: p.f.gvd };
      // 通用介面另記身分的短雜湊與影片來源的協定（不記網址與來源本身）
      if (gen) Object.assign(pr, { idh: shortHash(x.id), proto: genProto(p.video) });
      diag('live-probe', pr);
    }
    if (site.hold(x.id)) return adWait(x);
    // 上一次會話關掉時精華片段的來源剛換成 blob、還在載入：接手那一次切換（等它載入或失敗），不另外下載或切換
    const pend = p.video && corsPend.get(p.video);
    if (pend && pend(x)) return undefined;
    if ((yt || gen || p.f.vodPage) && p.video && !p.f.ready && !p.f.ended) return later(x);
    if (!p.live) {
      // 不是直播：符合一般影片條件（YouTube 一般影片、Twitch 錄影／精華片段）→ 一般影片模式（整個 run 不變）；其他照舊提示
      if (!p.vod) return off('not-live', site.noKey());
      x.mode = 'vod';
    }
    const AC = win.AudioContext || win.webkitAudioContext;
    const v = x.video = p.video;
    if (gen) {
      genPin = v;
      // 有版權保護（EME）：擷取到的是靜音或直接丟錯，先說原因
      if (v.mediaKeys) return off('no-audio', 'liveDrm');
    }
    // 精華片段的跨來源 MP4：第一次 SecurityError → 下載整個片段、來源換成 blob: 再試（包 4）；重試仍丟錯 → 先把播放器還原再提示
    let stream = null;
    try { stream = v.captureStream ? v.captureStream() : v.mozCaptureStream(); } catch (e) {
      if (corsCan(p, v, e)) return corsSwitch(x, v);
      corsUndo(x, 'restore');
      return off('no-audio', gen ? genNoAudioKey(e) : 'liveNoAudio');
    }
    try {
      const audio = stream.getAudioTracks();
      x.tracks = stream.getTracks ? stream.getTracks() : audio;
      if ((yt || gen || x.mode === 'vod') && !audio.length && x.waits < 20) { for (const tr of x.tracks) tr.stop(); x.tracks = null; return later(x); }   // 還沒有音軌：再等
      for (const tr of x.tracks) if (tr.kind === 'video') tr.stop();   // 只要聲音
      audio[0].addEventListener('ended', g(() => { if (run === x) rebind(x); }, 'live-track'));
      const ctx = x.ctx = new AC();
      x.src = ctx.createMediaStreamSource(stream);
      x.proc = ctx.createScriptProcessor(4096, 1, 1);
      x.mute = ctx.createGain();
      x.mute.gain.value = 0;   // 只取樣、不重複播放
      x.src.connect(x.proc).connect(x.mute).connect(ctx.destination);
      if (ctx.state === 'suspended') wake(x, ctx);
      x.chunker = createLiveChunker(ctx.sampleRate);
    } catch (_) {
      corsUndo(x, 'restore');
      return off('no-audio', 'liveNoAudio');
    }
    x.corsBack = null;   // 擷取成功：保留 blob 來源（關掉再開也不換回）
    x.proc.onaudioprocess = g((e) => onAudio(x, e), 'live-audio');
    if (x.mode === 'vod') {
      // 一般影片：播放操作只收尾／換段、不關會話（見 vodEvent）；回到前景時重畫一次
      for (const type of VOD_EVENTS) { const fn = g(() => vodEvent(x, type), 'vod-event'); v.addEventListener(type, fn); x.ls.push([v, type, fn]); }
      const vis = g(() => { if (run === x && !doc.hidden) render(x); }, 'vod-visible');
      doc.addEventListener('visibilitychange', vis);
      x.ls.push([doc, 'visibilitychange', vis]);
    } else {
      const onPause = g(() => { if (run === x) pause(x); }, 'live-pause');
      // 通用介面的 emptied 不是暫停：播放器重新接上媒體源（下面的 media 走重綁）
      for (const type of gen ? ['pause', 'ended'] : ['pause', 'emptied', 'ended']) { v.addEventListener(type, onPause); x.ls.push([v, type, onPause]); }
    }
    if (!gen && (yt || x.mode === 'vod')) { const fn = g(() => checkId(x), 'live-meta'); v.addEventListener('loadedmetadata', fn); x.ls.push([v, 'loadedmetadata', fn]); }
    // 通用介面：這裡已經就緒，之後的 emptied／loadedmetadata＝這個元素換了內容（網址、來源可能都沒變）。
    // 一般影片 → 換片（emptied 先由 vodEvent 收尾）；直播 → 重綁（有次數上限）
    if (gen) {
      const media = g(() => { if (run !== x) return; if (x.mode === 'vod') off('nav'); else rebind(x); }, 'live-media');
      for (const type of ['emptied', 'loadedmetadata']) { v.addEventListener(type, media); x.ls.push([v, type, media]); }
      // 一般影片：同一個 MediaSource 裡換內容不發上面兩個事件，只看得到長度改變——和這次記下的長度差至少一塊、或變成無限大／NaN＝換片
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
  // 片段是 CDN 上的 MP4（跨來源）：直接 captureStream 丟 SecurityError。使用者按下開啟時才做一次「下載成同源的 blob」：
  // fetch(來源, cors、不帶 cookie、不加標頭；最多 20 秒、200 MB；下載中播放器完全不碰) → createObjectURL → 記下時間、暫停與否、倍速
  // → src 換成 blob: → loadedmetadata 後還原、原本在播就 play() → 再擷取一次（blob: 是同源，擷取得到聲音）。
  // 不用 crossOrigin='anonymous' 重設同一個 src（實測 2026-12-12，使用者的 Edge）：片段 CDN 對媒體元素的匿名請求一律失敗
  // （video error code 4；換片段、首次載入、加快取破壞參數都一樣），而 Twitch 播放器在 error 時會自己把 src 清空、顯示「無法觀看（#4000）」，
  // 我們的還原救不回來；同一個網址用 fetch（cors、不加 Range——加了會觸發預檢而失敗）回 200，12 MB 的片段不到 1 秒下載完。
  // 每個元素的同一個來源只試一次（下載中被關掉、下載遇到網路錯或逾時不算，使用者再開會重新下載）；直播頁與 MSE（blob:）不走這條。第一次開字幕時影片會短暫停頓一次（換來源）
  const corsTried = new WeakMap();   // video → 試過的來源
  const CORS_FETCH_MS = 20000;   // 下載逾時
  const CORS_MAX_BYTES = 200 * 1024 * 1024;   // 下載上限（看 content-length；沒有就邊讀邊算）
  const CORS_LOAD_MS = 10000;   // 換成 blob 後等載入
  const srcOf = (v) => String(v.currentSrc || v.src || '');
  function corsCan(p, v, e) {
    const s = srcOf(v);
    // 只試 https: 的來源（blob:／MSE、已換成的 blob、data: 都不是）
    return !yt && p.f.vodPage === true && !!e && e.name === 'SecurityError' && /^https:/i.test(s) && corsTried.get(v) !== s;
  }
  const playOn = (v) => { try { const r = v.play(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (_) { /* 忽略 */ } };

  // 下載整個片段（不碰播放器）：成功 → ok(blob)；失敗 → bad(why)（network／status／timeout／size／none）。回傳中止函式（中止後兩個都不呼叫）
  function corsFetch(url, ok, bad) {
    let live = true;
    let timer = null;
    let ac = null;
    const end = () => { live = false; clearTimeout(timer); timer = null; };
    const stop = () => {
      if (!live) return;
      end();
      try { ac.abort(); } catch (_) { /* 忽略 */ }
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

  // blob 來源的回收：video → 收回函式（同一元素最多一個）。播放器之後換成別的來源（Twitch 換片段沿用同一個元素、自己改畫質）→
  // emptied／loadstart 時 src 與 currentSrc 都不是這個 blob 了才收回（剛換上時 currentSrc 可能還沒跟上）；成功擷取後關字幕也不換回、不收回。
  // 網站把整個 <video> 移除或換掉而沒換來源時不會有那兩個事件：用 Map 記住目前的持有者（每個元素最多一個、不在頁面上的會被收掉，所以只有少數幾個），
  // 在下一次開始切換、會話關掉（含播放器重綁）時 corsSweep 收掉已不在頁面上的（不用計時器輪詢）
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
      try { URL.revokeObjectURL(u); } catch (_) { /* 已收回 */ }
    };
    const chk = g(() => { if (String(v.currentSrc || '') !== u && String(v.src || '') !== u) drop(); }, 'live-cors');
    for (const type of ['emptied', 'loadstart']) { v.addEventListener(type, chk); ls.push([type, chk]); }
    corsBlobs.set(v, drop);
    return drop;
  }

  // 進行中的切換：video → join(x)（新會話接手；身分不符時自己收掉、回 false）。播放器的還原跟著切換走、不跟著會話走（Codex 審 diff 1）
  const corsPend = new WeakMap();
  function corsSwitch(x, v) {
    const from = srcOf(v);
    const id = x.id;
    corsSweep();   // 網站換掉的舊 <video> 還持有 blob：收回
    corsTried.set(v, from);
    const ls = [];
    let phase = 'fetch';   // fetch＝下載中（播放器沒碰）→ load＝src 已換成 blob、等載入 → end
    let want = from;   // 播放器現在應該是的來源（換成 blob 後就是 blob 網址）
    let timer = null;
    let cancel = null;   // 中止下載
    let drop = null;   // 收回 blob
    let st = null;   // 換來源前一刻的播放狀態
    // 等著這次切換的會話；null＝會話已關（off 呼叫 x.cors＝release）：只做完播放器的還原，不重試、不開會話、不呼叫 off
    let owner = x;
    const detach = () => {
      if (owner && owner.cors === release) owner.cors = null;
      owner = null;
    };
    // 只清掉自己的監聽與計時器
    const done = () => {
      phase = 'end';
      clearTimeout(timer);
      timer = null;
      for (const [type, fn] of ls) v.removeEventListener(type, fn);
      ls.length = 0;
      if (corsPend.get(v) === join) corsPend.delete(v);
    };
    // 會話關掉：下載中 → 中止下載、播放器什麼都不碰（這次不算試過，再開會重新下載）；換了來源之後 → 只放開會話，播放器的還原照樣做完
    function release() {
      if (phase === 'fetch') {
        done();
        if (cancel) cancel();
        cancel = null;
        if (corsTried.get(v) === from) corsTried.delete(v);
      }
      detach();
    }
    // 播放器的身分：網址還是這個片段、來源還是該有的那個。不符 → 不碰播放器（那時已是別的片段）、不還原、不重試
    const same = () => site.id(true) === id && srcOf(v) === want;
    // 結束這次切換：清監聽與計時器、放開會話；回傳還在等的會話（會話換了就是 null：不能把新的會話關掉）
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
    // 還原播放器：src 設回原本的網址、時間（metadata 還沒載入時設 currentTime＝開始位置）、倍速、原本在播就播；收回 blob
    const back = () => {
      if (!same()) return false;
      const safe = (f) => { try { f(); } catch (_) { /* 忽略 */ } };
      safe(() => { v.src = from; });
      safe(() => { v.currentTime = st.t; });
      safe(() => { v.playbackRate = st.rate; });
      if (!st.paused) playOn(v);
      if (drop) drop();
      return true;
    };
    // 下載失敗：播放器沒碰過，不用還原。網路錯、逾時是暫時的 → 不算試過，使用者下一次手動開啟會重新下載（不自己重試）；
    // 非 2xx、超過上限、建不出 blob 照舊只試一次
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
      try { v.currentTime = st.t; } catch (_) { /* 忽略 */ }
      try { v.playbackRate = st.rate; } catch (_) { /* 忽略 */ }
      if (!st.paused) playOn(v);
      diag('live-cors', { step: 'reloaded' });
      if (!w) return undefined;   // 會話已關：載入成功就保留 blob，只還原時間與播放
      w.corsBack = back;   // 重試仍失敗時還原
      return capture(w);
    }, 'live-cors');
    // 下載完：身分不符（換了片段）→ 不碰播放器、不建 blob；否則記下播放狀態、src 換成 blob、等載入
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
    // 關掉後又開了新會話（同一個播放器、切換還在等）：新會話接手這一次切換，不另外下載、不另外切換、不重複 seek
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
  // 切換後重試失敗（擷取仍丟錯、等不到就緒）：播放器還原（身分不符就不碰），診斷記一次
  function corsUndo(x, why) {
    const b = x.corsBack;
    x.corsBack = null;
    if (b && b()) diag('live-cors', { step: why });
  }

  // 媒體還沒就緒（YouTube、Twitch 錄影／精華片段，修訂 4）：每 0.5 秒再看一次，最多 10 秒
  function later(x) {
    if (++x.waits > 20) { corsUndo(x, 'restore'); return off('not-ready', 'liveNoAudio'); }
    x.timer = setTimeout(g(() => { x.timer = null; if (run !== x) return; if (site.id(true) !== x.id) off('nav'); else capture(x); }, 'live-wait'), 500);
    return undefined;
  }

  // AudioContext 開起來是 suspended（瀏覽器還沒允許這一頁出聲；三種網站都一樣）：叫 resume()，LIVE_WAKE_MS 後還是 suspended
  // 就說原因、關掉這次（以前會一直沒有字幕、也沒有提示）。不准出聲時 resume() 的 Promise 可能一直不回，所以用計時器看結果
  function wake(x, ctx) {
    try { const r = ctx.resume(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (_) { /* 照樣等計時器 */ }
    x.wake = setTimeout(g(() => { x.wake = null; if (run === x && ctx.state === 'suspended') off('no-audio', 'liveNeedClick'); }, 'live-wake'), LIVE_WAKE_MS);
  }

  // 換頁、換片（YouTube 的換頁事件、loadedmetadata）：身分變了就停止
  function checkId(x) {
    if (x && run === x && site.id(true) !== x.id) off('nav');
  }

  // 廣告與轉場（YouTube，修訂 3、Codex#1）：整個停掉（丟掉排隊與累積到一半的音訊、送 /stop、晚到的回應不理），開關留著；
  // 每 0.5 秒重新找播放器看一次：廣告結束、播放器回到同一支、沒暫停、開關還開著才開新會話（音軌就緒由 capture 等）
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

  // /start 回來時已經關掉（或換成新的一次）→ 那個會話照樣 /stop
  function begin(x) {
    const body = noProto();
    body.targetLang = view.targetLang;
    if (x.wantInterim) body.interim = true;   // 宣告支援暫定字幕（伺服器的開關也開著才會啟用）
    if (x.mode === 'vod') body.mode = 'vod';   // 一般影片（舊伺服器忽略這個鍵、回應沒有 mode → 照直播的做法，修訂 1 的 R5）
    req(LIVE_START_PATH, body, (r) => {
      const j = isObj(r.json) ? r.json : {};
      const sid = /^[0-9a-f]{32}$/.test(j.sessionId) ? j.sessionId : '';
      if (run !== x) return sid && sendStop(sid);
      const iss = liveIssueOf(r);
      if (iss) return issue(x, iss);
      if (!sid) return off('start', 'liveFailed');
      Object.assign(x, { sid, seq: 0, cursor: 0, next: 'poll', cfails: 0, pfails: 0, queue: [], ist: null, uttSeen: noProto() });
      // Claude Code 無法使用、這次會話暫時改用本機模型：就緒後提示一陣子（fbUntil；見 setState）
      x.fb = fallbackNoteKey(fallbackEngineOf(j));
      x.fbUntil = 0;
      if (x.fb) diag('live-fallback', { engine: fallbackEngineOf(j) });
      if (x.fb) engArmed = false;   // 暫時改用別的引擎：只留既有的備援提示
      if (x.mode === 'vod') vodBegin(x, j);
      setState(x, j.state, j.errorCode, j.noInstance === true);
      return pump();
    });
  }

  // ---- 一般影片（YouTube、Twitch 錄影／精華片段；plans/imt-lite-vod-speech.md、plans/yakuru-twitch-vod.md）----
  // 新會話：伺服器支不支援（回應的 mode）；這個會話的塊紀錄、等結果的塊、切斷指令從頭來（seq 從 0 起算）；字幕庫換片或換目標語言才換新的
  function vodBegin(x, j) {
    x.vodOk = j.mode === 'vod';
    Object.assign(x, { pend: [], log: noProto(), cutSeg: null, needStart: false, resetSeq: 0 });
    const sk = gen ? genStoreKey(x) : x.id;   // 通用介面：同一個網址也要是同一個元素、同一次載入
    if (x.vodOk && !(vodStore && vodStore.id === sk && vodStore.lang === view.targetLang)) vodStore = { id: sk, lang: view.targetLang, cues: [], done: [], n: 0 };
    diag('live-mode', { mode: 'vod', server: x.vodOk ? 'vod' : 'legacy' });
  }

  const vodKeeps = (x) => x.mode === 'vod' && x.vodOk === true;   // 一般影片＋新伺服器：播放操作不關會話
  const vodIdle = (x) => vodKeeps(x) && !x.capturing && !x.queue.length;   // 沒在擷取、也沒有要送的塊 → 長輪詢

  // 「已送過」：已定案（字幕庫）＋這個會話等結果的塊（擷取中不算自己這一段的）
  function vodSentRanges(x) {
    let r = vodStore ? vodStore.done : [];
    for (const c of x.pend) if (!(x.capturing && c.seg === x.seg)) r = vodRangesAdd(r, c.t0, c.t1);
    return r;
  }
  // t 落在已送過的範圍、而且離那段的結尾還有「一個回呼＋VOD_EDGE_S」以上 → 不必送（照時間顯示）
  function vodAhead(x, t, dur) {
    const r = vodRangeAt(vodSentRanges(x), t);
    return !!r && r[1] - t > dur + VOD_EDGE_S;
  }

  // 一般影片的「能不能送音」（canSend 的反面）：回不能送的原因（列舉值），'' ＝可以送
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

  // 一般影片的音訊回呼：連續性檢查（擷取中這次的開頭和上次的結尾差超過一個回呼＝跳轉）→ 能送就送（開新段）、不能就收尾並決定畫面
  function onAudioVod(x, e) {
    // Twitch 換片（實測：網址先變、<video> 沿用）沒有換頁事件：第一個音訊回呼就收掉，不把新片的聲音當舊片送
    if (!yt && site.id(true) !== x.id) { off('nav'); return; }
    const v = x.video;
    const data = e.inputBuffer.getChannelData(0);
    const rate = finiteOr(v.playbackRate, 1) > 0 ? finiteOr(v.playbackRate, 1) : 1;
    const dur = (data.length / x.ctx.sampleRate) * rate;
    const t1 = finiteOr(v.currentTime, 0) - VOD_CAPTURE_LAG_S;
    const t0 = t1 - dur;
    if (x.capturing && x.lastT !== null && Math.abs(t0 - x.lastT) > dur + VOD_SELF_MARGIN_S) { x.jumped = true; halt(x, 'jump'); }
    x.lastT = t1;
    if (x.vodOk !== true) return;   // /start 還沒回：不送（同直播：會話就緒前的音訊丟掉）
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

  // 開新段：重置分塊器（丟掉前一段殘留）、段號加一；畫面切回跟播（照時間顯示中或拖曳過 → 清掉舊的行）；在等的長輪詢取消（音訊不用等它）
  function vodSegStart(x, t0, rate) {
    segNo += 1;
    Object.assign(x, { seg: segNo, capturing: true, segT1: t0, segRate: rate });
    x.chunker.reset();
    if (x.view !== 'roll' || x.jumped) x.lines = [];
    else { const now = performance.now(); x.lines = x.lines.map((l) => ({ ...l, at: now })); }   // 原地恢復：凍住的行從現在起算 15 秒
    x.jumped = false;
    x.rollSeg = x.seg;
    vodSetView(x, 'roll', 'capture');
    if (rate > VOD_FAST_RATE) vodFast(x);
    if (x.lp && x.busy) {
      const h = x.busy;
      Object.assign(x, { busy: null, tok: null, lp: false, next: 'chunk' });
      try { h.abort(); } catch (_) { /* 忽略 */ }
    }
  }

  function vodEnqueue(x, c) {
    c.seg = x.seg;
    if (x.queue.push(c) > 2) { x.queue.shift(); x.drops++; }
  }

  // 收尾：交出累積到一半的那塊、記下要叫伺服器切斷的段號（送完這一段的塊之後的下一次取件帶 flushSeg）；會話、字幕庫、取件都保留
  function halt(x, why, andPump = true) {
    if (!x.capturing) return;
    x.capturing = false;
    const c = x.chunker.drain();
    if (c) vodEnqueue(x, c);
    x.cutSeg = x.seg;
    diag('vod-cut', { why });
    if (andPump) pump();
  }

  // 畫面狀態（狀態條件決定，不靠延遲）：擷取中＝跟播；沒在擷取時，播放頭在已送過的範圍（播放中、剛拖曳過、或跟播畫面還沒有任何一段）
  // → 照時間顯示；拖到沒聽過的地方 → 清空跟播的行（之後播放時開新段）。暫停中沒拖曳 → 不換（跟播畫面凍住，晚到的句子照樣加上）
  function vodView(x, why) {
    if (!vodKeeps(x) || x.capturing) return;
    const v = x.video;
    if (v.seeking || site.hold(x.id)) return;   // 廣告中的時間是廣告自己的：不據此換畫面（結束後依正片位置重新決定）
    if (vodAhead(x, finiteOr(v.currentTime, 0), 0)) {
      if (x.view !== 'align' && (x.jumped || !v.paused || x.rollSeg === -1)) vodSetView(x, 'align', why);
      x.jumped = false;
      return;
    }
    if (!x.jumped) return;
    x.jumped = false;
    x.lines = [];
    x.rollSeg = -1;   // 跳轉前那一段晚到的句子不進新的畫面（修訂 1 的 R3）
    vodSetView(x, 'roll', why);
    render(x);
  }

  function vodSetView(x, to, why) {
    if (x.view === to) return;
    diag('vod-state', { from: x.view, to, why });
    x.view = to;
    if (x.video && x.video.isConnected) render(x);
  }

  // 照影片時間顯示的行（字幕庫）
  function vodAlignLines(x) {
    if (!vodStore || !x.video) return [];
    return vodCuesAt(vodStore.cues, finiteOr(x.video.currentTime, 0), view.displayLines).map((c) => ({ src: c.src, dst: c.dst, lang: c.lang, eng: c.eng || '' }));
  }

  // 暫定列：直播照舊；一般影片只在跟播＋擷取中、而且是目前這一段的語段（伺服器帶了 startSeq 才比）
  function vodInterimOk(x) {
    if (!vodKeeps(x)) return true;
    if (x.view !== 'roll' || !x.capturing) return false;
    const it = x.ist && x.ist.it;
    if (!it || !Number.isInteger(it.startSeq)) return true;
    const lg = x.log[it.startSeq];
    return !!lg && lg.seg === x.rollSeg;
  }

  // 一次性提示（倍速、辨識跟不上）：顯示 VOD_NOTICE_MS；廣告中一直顯示廣告中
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
  // 進出廣告：提示切換；進廣告時當成一次跳轉（結束後依正片當下的位置重新決定：已定案 → 照時間顯示，否則清掉舊行、開新段跟播），
  // 並馬上重畫（廣告中不畫字幕行）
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

  // 一般影片的播放事件。新伺服器：只收尾／換段、決定畫面；舊伺服器（R5）：照直播流程結束會話、條件恢復時開新會話；/start 還沒回：不理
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

  // 舊伺服器的一般影片（R5）：拖曳、倍速改變 → 結束會話；正在播放就馬上開新會話，否則等 playing（同暫停）
  function vodLegacyCut(x, why) {
    const v = x.video;
    if (v && !v.paused && !v.seeking && !v.ended) { off(why, '', true); return start('resume', '', true); }
    return pause(x, '', why);
  }

  // /chunk 回來：伺服器收下（沒拒收）的塊進「等結果」；拒收 → 每段提示一次辨識跟不上
  function vodChunkDone(x, c, seq, j) {
    if (j.dropped === true && x.behindSeg !== c.seg) { x.behindSeg = c.seg; vodNotice(x, 'vodBehind'); }
    if (j.accepted === true && j.dropped !== true && Number.isFinite(c.t0) && seq >= x.resetSeq) x.pend.push({ seq, t0: c.t0, t1: c.t1, rate: c.rate, seg: c.seg });
  }

  // 撤回一段（翻譯或辨識出錯的句子）：已定案與等結果的都拿掉，之後播到會重新辨識
  function vodUnsend(x, a, b) {
    if (vodStore) vodStore = { ...vodStore, done: vodRangesRemove(vodStore.done, a, b) };
    x.pend = x.pend.filter((c) => c.t1 <= a || c.t0 >= b);
  }

  // /poll 回來（新伺服器）：settled 之前的「等結果」搬到已定案；flushed 清掉切斷指令；帶 span 的句子進字幕庫（出錯的撤回那段），
  // 只有目前跟播那一段的句子進跟播畫面（R3）。回要交給跟播畫面的項目
  function vodOnPoll(x, v) {
    // 辨識程式重啟（伺服器的 resetSeq 變大）：這之前送出、還沒定案的塊撤回（已定案與字幕庫保留），之後的 settled 不能定案它們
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
      // eng＝這一句實際用的引擎（引擎提示用：關掉再開、照時間畫出這一句時標它當時的引擎；略過的句子不算）
      if (m && l) vodStore = { id: vodStore.id, lang: vodStore.lang, ...vodStoreAdd(vodStore, { start: m.start, end: m.end, ...l, eng: it.skipped ? '' : engineNameOf(it) }) };
      const lg = x.log[it.span.startSeq];
      if (lg && lg.seg === x.rollSeg) roll.push(it);
    }
    return roll;
  }

  // 隔離自檢與模型載入中不送（伺服器也不收）；standby、可重試的錯誤照送（伺服器靠 /chunk 重新載入）；最多排 2 塊
  function onAudio(x, e) {
    if (run !== x) return;
    if (x.mode === 'vod' && x.vodOk !== false) { onAudioVod(x, e); return; }   // 一般影片（新伺服器或還不知道）
    if (site.hold(x.id)) { adWait(x); return; }
    if (x.mode === 'vod' && vodLegacyJump(x, e)) return;   // 舊伺服器的一般影片（R5）：不發事件的跳轉也照直播流程重開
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
      halt(x, 'ad', false);   // 一般影片：廣告中收尾、不關會話，照常取件
    }
    if (site.id(true) !== x.id) return off('nav');
    if (x.next !== 'poll' && x.queue.length) return send(x, x.queue.shift());
    if (x.next === 'poll' || vodIdle(x)) return send(x, null);   // 一般影片沒在擷取：長輪詢一個接一個（不經計時器，背景分頁也不被節流）
    if (!x.timer) x.timer = setTimeout(g(() => { x.timer = null; x.next = 'poll'; if (run === x) pump(); }, 'live-timer'), 400);
    return undefined;
  }

  function send(x, c) {
    const body = noProto();
    body.sessionId = x.sid;
    const vk = vodKeeps(x);
    if (c) {
      if (site.tags && !x.langs.length && x.seq % 4 === 0) readLangs(x);   // 第一塊時讀；讀不到每 4 塊（約 2 秒）再讀；YouTube 不帶
      if (x.langs.length) body.languages = x.langs;
      body.seq = x.seq++;
      body.sampleRate = LIVE_RATE;
      body.pcmBase64 = c.pcmBase64;
      if (vk && Number.isInteger(c.seg)) {
        body.seg = c.seg;   // 一般影片：段號（伺服器換段先切斷）；記下這塊的影片時間，結果回來時換算
        if (Number.isFinite(c.t0)) {
          x.log[body.seq] = { t0: c.t0, rate: c.rate, seg: c.seg };
          delete x.log[body.seq - VOD_CHUNK_LOG_MAX];
        }
      }
    } else {
      body.after = x.cursor;
      body.waitMs = vodIdle(x) ? VOD_IDLE_WAIT_MS : 0;
      if (x.ist) body.interimRev = x.ist.rev;   // 伺服器回過 interimRev 才帶（原樣帶回）
      // 一般影片的切斷（R1）：要切的那段的塊都送完了才帶；伺服器回 flushed 才不再帶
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
      if (run !== x || x.tok !== tok) return undefined;   // 換了一次、或這個請求已被取消（一般影片開始擷取時取消長輪詢）
      x.busy = null;
      x.lp = false;
      const k = c ? 'cfails' : 'pfails';   // 上傳與取件各自計數，各自成功才歸零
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
    // 一般影片沒在擷取（暫停、廣告、結束、照時間顯示）＝跟播畫面凍住：現有的行不做 15 秒淘汰（年齡改成現在），新到的照樣加上
    const frozen = vodKeeps(x) && !x.capturing;
    const kept = frozen ? x.lines.map((l) => ({ ...l, at: now })) : x.lines;
    const shownItems = vodKeeps(x) ? vodOnPoll(x, v) : v.items;
    x.lines = liveLinesAfter(kept, shownItems, view.displayLines, now, view.targetLang);
    // 引擎提示（H2）：第一句真的有譯文的字幕上畫面時才出現（一般影片照時間顯示或廣告中時，跟播的行不上畫面 → 等下一次）
    const eng = engArmed && !x.fb && !(vodKeeps(x) && (x.view === 'align' || site.hold(x.id))) ? liveEngineHintOf(shownItems) : '';
    noteFinals(x, v.items);
    x.ist = liveInterimNext(x.ist, v, now);
    noteInterim(x);
    // 終止錯誤和最後一句（例如退回原文的那句）同一次回來：先畫出來，停止時保留字幕、旁邊顯示錯誤提示
    if (v.items.length && x.lines.length && x.video && x.video.isConnected && liveStatusOf(v.state, v.errorCode, v.noInstance === true).fatal) { x.keep = true; render(x); }
    setState(x, v.state, v.errorCode, v.noInstance === true);
    if (run !== x) return;
    const p = site.probe();
    if ((yt || gen || x.mode === 'vod') && site.id(true) !== x.id) off('nav');   // YouTube、其他網站、一般影片渲染前再比一次影片身分（修訂 2）
    else if (p.video !== x.video || !x.video.isConnected) rebind(x);
    else if (x.mode !== 'vod' && !site.still(p, x)) off('ended', 'liveNotLive');   // 一般影片沒有「直播結束」：結束由事件處理
    else {
      render(x);
      if (eng && engArmed) showEngineHint(x, eng);
    }
  }

  // 暫定字幕的診斷（不含文字；只有帶語段編號的回應——伺服器啟用了暫定——才記）。時間用 Date.now()：伺服器的 firstSentAt／lastSentAt
  // 是同一台電腦的 Date.now()（伺服器把那一塊音訊交給辨識程式的時間）。
  // live-interim：一句的暫定第一次上畫面（first，firstCharMs＝語段第一塊音訊送出 → 第一次有字）、暫定譯文第一次出現（dstFirst）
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

  // live-final：帶語段編號的定稿上畫面——hadInterim、savedMs（暫定首字 → 定稿）、firstCharMs（沒有暫定的句子：音訊 → 定稿）、
  // endToFinalMs（語段最後一塊音訊送出 → 定稿上畫面）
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
    else toast(st.key || vodToastKey(x) || liveFallbackKey(x));   // 一般影片：正常出字時維持廣告中／一次性提示
  }

  // 暫時改用本機模型的提示：就緒後 LIVE_FALLBACK_NOTICE_MS 內顯示（之後的狀態更新收掉）
  function liveFallbackKey(x) {
    return x.fb && x.fbUntil && performance.now() < x.fbUntil ? x.fb : null;
  }

  // 停止類（別的分頁開了、停用、致命錯誤）不自動重開；SESSION_NOT_FOUND（過期或伺服器重啟）重開一次；連線失敗重試兩次
  // 一般影片（新伺服器）的 SESSION_NOT_FOUND：這個會話等結果的範圍改回沒送過（R2）；沒在擷取 → 等下次能送音時才 /start（不算重開次數）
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

  // 暫停／播放器重置（pause、ended、emptied）：整個清掉；同一頻道的主播放器 <video>（換過的新元素也算）再播放、
  // 開關還開著 → 開新會話（唯一不是親手操作的開始）。playing 不冒泡，在 document 的捕獲階段聽
  // key／why：舊伺服器的一般影片（R5）也走這裡，不顯示「已暫停」（YouTube 自己有暫停畫面）
  function pause(x, key = 'livePaused', why = 'pause') {
    off(why, key, true);
    held = x.id;
    const fn = g((e) => {
      if (e.target !== site.probe().video) return;
      unwatch();
      if (on && !run && site.id(true) === x.id) start('resume', '', true);   // 廣告的 playing：start → capture 會轉去等廣告結束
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

  // 播放器換了 <video> 或音軌結束：同頻道（同一支影片）才重抓（沒就緒過連續最多 5 次）；已換台 → 停止、清掉開關
  function rebind(x) {
    // 通用介面的一般影片：影片元素被換掉、音軌結束＝內容換了，當成換片（字幕庫不沿用）；直播照常重綁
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

  // 停止並清理；key＝要顯示的原因（字幕層留 6 秒）；keep＝保留使用者的開關
  function off(reason, key, keep) {
    const x = run;
    run = null;
    if (subDrag) subDrag.abort('off');   // 拖曳中被關掉：當成取消、不寫入（其他網站還沒 arm() 時沒有拖曳控制器）
    hideEngineHint();       // 引擎提示跟著會話：每一條停止的路都立刻收起（含留著字幕層顯示原因的那條）
    if (!keep) { on = false; held = ''; unwatch(); engArmed = false; genPin = null; }   // 開關變回關：通用介面下次開啟重新挑影片
    if (reason === 'nav') vodStore = null;   // 換片：一般影片的字幕庫不留（關掉再開、重綁、會話重開都沿用）
    if (x) {
      clearTimeout(x.timer);
      clearTimeout(x.gone);
      clearTimeout(x.wake);
      const b = x.busy;
      x.busy = null;
      for (const [tg, type, fn] of x.ls) tg.removeEventListener(type, fn);
      if (x.cors) x.cors();   // 精華片段切換中：下載中就中止下載（播放器不碰）；換了來源之後放開這次切換（不重試、不開會話），播放器的還原照樣做完
      corsSweep();   // 持有 blob 的 <video> 已被網站移除：收回（播放器重綁 rebind 也是先走這裡）
      if (x.proc) x.proc.onaudioprocess = null;
      // 每一步各自收例外：一步失敗不影響其他步
      const safe = (f) => { try { f(); } catch (_) { /* 忽略 */ } };
      safe(() => b.abort());
      for (const n of [x.src, x.proc, x.mute]) safe(() => n.disconnect());
      for (const tr of x.tracks || []) safe(() => tr.stop());
      safe(() => x.ctx.close().catch(() => {}));
      if (x.sid) sendStop(x.sid);
      diag('live-stop', { reason, chunks: x.seq, drops: x.drops, state: x.state || null });
    }
    note = key || '';
    const v = key && ((x && x.video) || site.probe().video);
    // YouTube、其他網站、Twitch 錄影／精華片段頁：按了卻沒開一定留紀錄、一定有提示（沒有播放器也顯示；其他網站的影片可能已經被拿掉）
    const loud = yt || gen || site.vodPage();
    if (loud && key && !x) diag('live-note', { key, player: !!v });
    if (!v && !(loud && key)) return unmount();
    mount(v || null);
    if (!(x && x.keep)) { stackEl.textContent = ''; stackEl.className = 'stack'; }
    toast(key);
    noteTimer = setTimeout(g(unmount, 'live-note'), 6000);
    return undefined;
  }

  // 使用者親手開關（快捷鍵、選單、懸浮球面板）都走這裡；自動恢復、廣告結束、重抓 <video> 直接呼叫 start、不經過這裡
  function toggle(trigger, sc) {
    autos = 0;
    if (!run && !on) {
      // 載入器：使用者打開字幕了，順便查新版（外層自己節流；框架裡不查）。只開字幕的人（YouTube、Twitch）以前一直不會查
      callHost(loaderHost, 'notifyPlayerOpen');
      return start(trigger, sc);
    }
    diag('live-toggle', { to: 'off', trigger });
    return off('user');
  }

  // 快捷鍵：按的是任一支援的直播快捷鍵就算（共用快取可能過時：設定頁存了檔、刷新快取的請求卻失敗）。
  // 關著時一律先讀伺服器設定，鍵和伺服器上的不符或關閉就不啟動（start 裡比對，讀到的設定順便寫回快取）；
  // 開著時按的是快取或剛讀到的鍵才關。只有和快取相符時才攔下按鍵（設成不使用時網頁照常收到）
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
  // 不包在 g() 裡：拖曳出錯只停用拖曳，不關字幕。
  // 拖出影片範圍（plans/imt-lite-live-caption-ux.md 設計 A）：比例相對字幕層（影片可見矩形；和 v1 的錨點相同），可停留範圍＝page 模式整個視窗、
  // player 模式整個播放器盒子（含黑邊）；控制列帶（播放器底往上 LIVE_SAFE_BOTTOM_PX）取代以前的底邊下限；預設位置也夾在範圍內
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
      // page：有裁切區（影片在捲動容器裡）就停在裁切區內，沒有就整個視窗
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
  // 掛上全部常駐的監聽、建拖曳控制器、記 live-init，然後註冊選單（armCbs）。YouTube、Twitch 一啟動就做（和以前同一個時間點）；
  // 其他網站（晚啟動）閒置時只有 document 上一個捕獲階段的 playing 監聽，等第一支合格的影片正在播放才做——沒有影片的網頁不搶 Alt+L、不掛滑鼠監聽
  const armCbs = [];
  function arm() {
    if (armed) return;
    armed = true;
    doc.addEventListener('fullscreenchange', onFullscreen);
    win.addEventListener('keydown', g(onKey, 'live-key'), true);
    win.addEventListener('pagehide', g(() => { if (run || on) off('pagehide'); }, 'live-pagehide'));
    subDrag = createSubDrag(subDragOpts);
    if (gen) for (const type of ['emptied', 'loadedmetadata', 'durationchange']) doc.addEventListener(type, genLoaded, true);   // 數每個元素的載入次數（genStoreKey）
    // 單頁應用換頁（控制器在整個網域都在，從首頁點進直播也能開）；暫停／廣告暫停中離開那支影片 → 取消待恢復、關掉開關
    if (yt) doc.addEventListener(YT_NAV_EVENT, g(() => { if (run) checkId(run); else if (on && held && site.id(true) !== held) off('nav'); }, 'live-nav'));
    diag('live-init', gen ? { shortcut: view.shortcut, known: view.known, site: 'gen' } : { shortcut: view.shortcut, known: view.known });
    // 晚註冊的選單：註冊出錯只記一行，不關掉字幕功能
    for (const cb of armCbs.splice(0)) { try { cb(); } catch (e) { diag('live-error', { where: 'menu', message: errMsg(e) }); } }
  }
  if (!gen) arm();
  else {
    // playing 不冒泡、捕獲階段收得到（穿不過 shadow root 的邊界：shadow root 裡的影片不在範圍內）；只有正在播放的合格影片才算，
    // 只有暫停中的影片（例如播一下就停）繼續等。頁面載入時已經在播（事件已經過了）→ 啟動當下先看一次
    const look = g(() => {
      const p = site.probe();
      if (!p.video || !p.f.playing) return;
      doc.removeEventListener('playing', look, true);
      arm();
    }, 'live-arm');
    doc.addEventListener('playing', look, true);
    look();
  }
  // 名稱（D3 a；plans/yakuru-twitch-vod.md D1 a）：選單在 YouTube、Twitch 與其他網站都是「直播／影片語音字幕」；面板那一列照模式
  // （開著照目前的 run，還沒開照播放器判斷；其他網站和 YouTube 同一套）。Twitch 的列：一般影片會話或錄影／精華片段頁＝「影片語音字幕」，其他「直播字幕」
  const rowKey = () => {
    if (tw) return (run && run.mode === 'vod') || site.vodPage() ? 'vodTitle' : 'liveTitle';
    if (run) return run.mode === 'vod' ? 'vodTitle' : 'liveTitle';
    try { const p = site.probe(); return !p.live && p.vod ? 'vodTitle' : 'liveTitle'; } catch (_) { return 'liveTitle'; }
  };
  return { available: () => { try { return site.can(); } catch (_) { return false; } }, isOn: () => on || !!run, note: () => note, toggle: g(toggle, 'live-toggle'),
    menuKey: () => 'liveMenuYt', rowKey,
    // 選單項目什麼時候註冊：YouTube、Twitch 馬上（armed 已是 true）；其他網站等第一支合格的影片播放
    whenReady: (cb) => { if (armed) cb(); else armCbs.push(cb); } };
}

// ===========================================================================
// 圖片翻譯（游標移到圖上 → 角落「譯」→ 交件／取件 → 伺服器產生的譯圖換掉原圖；plans/imt-lite-m7-image.md、
// plans/imt-lite-image-render.md 步驟 C 與審查後修訂 1、2）
// ===========================================================================
// 閒置只聽事件；有按鈕、狀態框或換過的圖才逐格檢查（修訂 6）。按了才讀設定、交件，不記結果（修訂 5）。診斷不記網址與文字。
// 換圖：先用獨立的 <img> 驗證候選網址（blob 優先、不行再 data，decode 成功才算），再逐項記下原值換掉
// （<img> 的 src／srcset／sizes、<picture> 裡每個 <source> 的 srcset；X 是背景兄弟的 background-image）。
// 還原、取消、換頁、圖被移除、網站自己換圖時，只把「目前值仍是腳本寫入的值」的項目寫回原值，網站改過的保留；blob 一律收回。
// 兩種網址都被網站的安全政策擋掉（一般 <img>；X 的背景兄弟不做）→ 譯圖解碼成 bitmap、畫在宿主裡 pointer-events:none 的 canvas，
// 每格疊在原圖可見的範圍上（plans/yakuru-image-canvas-fallback.md）；網頁 DOM 不動，還原時拿掉 canvas、收回 bitmap。
// 翻譯畫面這一頁（plans/yakuru-page-capture.md）：漫畫閱讀器的頁面是 canvas、blob: 的 <img> 或 blob: 背景圖，伺服器抓不到。
// 這三種由腳本讀像素（來源畫到自己新建的 canvas；絕不對網頁的 canvas 呼叫 getContext），一次擷取同時算出來源簽章與要上傳的 JPEG，
// 交件直接帶內容（伺服器 meta.imageContent）。blob 圖照一般 <img> 換 src；canvas 與背景圖一律走疊層、不改網頁元素。
// 入口：blob 圖也出「譯」按鈕；Alt+P／選單／懸浮球面板把畫面上看得到的大圖各按一次（已有在翻或翻好的就全部還原）。
// 選單與面板列晚註冊：游標第一次經過新來源的候選（或 Alt+P 找到）才出現。canvas 沒有事件可聽：有疊層或請求進行中時每格檢查，
// 每 PAGE_SIG_MS 取樣一次和送出當時的簽章比，換頁就拿掉；閒置不取樣。

const IMG_PROBE_MS = 5000;        // 候選譯圖網址的驗證期限
const IMG_FAIL_MIN_MS = 1500;     // 失敗訊息至少顯示多久（長訊息照字數延長，最多 4 秒）
const IMG_SLOW_MS = 15000;        // 等了這麼久還沒好 → 等待文案改成「圖片字多，翻譯中…（已等 N 秒）」
const IMG_SLOW_STEP_MS = 5000;    // 之後每隔這麼久更新一次秒數
const IMG_PARTIAL_MS = 3500;      // 部分結果（字太多、有些沒翻）的提示顯示多久（譯圖照常換上）
const IMG_OCC_STEP_PX = 32;       // canvas 疊層的遮擋取樣：網格間距從這裡起（圖太大時逐 px 放大間距，讓點數不超過下一行）
// 遮擋取樣最多幾個點。依據：1200×800 的畫布在間距 50px 時要 25×17＝425 點（兩端內縮 2px），430 讓它停在 50px、
// 50px 高的選單放在哪個高度都碰得到一列（400 會放大到約 53px，夾在兩列之間就漏）；更大的視窗間距跟著變大
const IMG_OCC_MAX_POINTS = 430;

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
  '.st{position:fixed;z-index:3;transform:translate(-50%,-50%);box-sizing:border-box;display:flex;align-items:center;gap:8px;max-width:260px;'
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
  const makeBitmap = typeof createImageBitmap === 'function' ? createImageBitmap : null;   // 換圖被擋時的備援（canvas 疊層）
  const Observer = typeof MutationObserver === 'function' ? MutationObserver : null;          // canvas 疊層的遮擋：看 DOM 變動
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };
  const SELF = {};
  let view = imageCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 閒置只看快照；按下去換成伺服器的設定
  let dead = false;
  let seq = 0;
  let host = null;
  let rootEl = null;
  let readds = 0;
  let transport = null;
  let hovered = null;          // 游標底下、出了按鈕的那張圖
  let hideTimer = null;
  let onBtn = null;            // 游標在哪一張的按鈕上
  let moveRaf = 0;
  let loopRaf = 0;
  let mv = null;               // 最後一次 pointermove { x, y, target, drag }
  let page = pageKey();
  let playerOpen = false;
  let occGen = 0;              // canvas 疊層的遮擋世代：DOM 變動、捲動、縮放視窗、滑到的元素換了、動畫結束時 +1，下一格重新取樣
  let occOn = false;           // 有畫布、正在看上面那些事件
  let occMo = null;
  const anim = new Map();      // 正在跑 CSS 動畫／transition 的元素 → 幾個在跑（同一個元素可能好幾個屬性同時 transition）
  // 元素 → { img（元素本身：<img>、<canvas> 或背景圖的元素）, kind: img｜blob｜canvas｜bg,
  //           src（img／blob：按鈕出現時的 currentSrc；bg：計算樣式的 background-image；canvas：''）, sib（X 的背景兄弟）,
  //           phase: idle｜loading｜done, btn, st（狀態框）, stTimer, req, handle, my（世代號）, swap（換圖紀錄）, blob（要收回的 blob 網址）,
  //           ov（疊層 { canvas, ctx, bitmap, key（上次畫的參數）, snap（<img> 來源的快照；canvas／bg 是 null）, occ（遮擋取樣的快取）}）,
  //           canvas：cw／ch（加入時的寬高）、sig（擷取時的來源簽章）、sigAt（上次取樣的時間）；bg：nw／nh（背景圖的自然尺寸）}
  const ents = new Map();
  const PAGE_KINDS = Object.freeze(['blob', 'canvas', 'bg']);   // 要讀像素、交內容的來源
  let content = readStored(IMAGE_CONTENT_KEY, '');   // 伺服器收不收圖片內容：'1'｜'0'｜''（還沒讀過設定：先當收，按下去讀到的為準）
  let anyContent = false;      // 記著 '0' 時，使用者動手（Alt+P、選單、面板、游標經過）那一下先照「收」挑候選，再由讀到的設定決定
  let rechecked = false;       // 這一頁讀過設定了（游標經過新來源時的重查只做一次）
  let lastHit = null;          // 游標底下由上往下第一個「圖或擋住的元素」（晚註冊的觸發條件用）
  let armed = false;           // 選單與面板列出現了沒（游標第一次經過新來源的候選、或 Alt+P 找到時）
  const armCbs = [];
  const listeners = [];
  // 分享這個分頁（plans/yakuru-tab-capture.md）：document-start 先留住 getDisplayMedia；框架裡不做
  const media = (() => { try { return typeof navigator !== 'undefined' && navigator.mediaDevices ? navigator.mediaDevices : null; } catch (_) { return null; } })();
  const askScreen = media && typeof media.getDisplayMedia === 'function' ? media.getDisplayMedia : null;
  // 只拍閱讀器容器（plans/yakuru-tab-element-capture.md）：同樣先留住腳本環境裡的 RestrictionTarget.fromElement（不另外去網頁那一側拿）
  const limFrom = (() => { try { return typeof RestrictionTarget !== 'undefined' && RestrictionTarget && typeof RestrictionTarget.fromElement === 'function' ? RestrictionTarget.fromElement.bind(RestrictionTarget) : null; } catch (_) { return null; } })();
  // 分享中的分頁畫面 { stream, tracks, track, video, onEnd,
  //   lim（生效中的限制，見 limOpen）, limPend（建立中的）, unlim（解除中：Promise）, limK0（建立當下的整頁倍率）, limFails, limNo, limBan,
  //   ping（製造重畫的元素與狀態）, vf（最近一格 { cap, w, h, n }）, vfOn, vfcSeen（<video> 通知過新的一格）}
  let tab = null;
  let tabGone = '';            // 上一次停掉串流的原因（'wrong'＝分享的不是這個分頁）
  let tabAsk = null;           // 等使用者按允許的要求 { id, ents }；作廢＝設成 null，之後才回來的串流立刻停掉
  let tabSeq = 0;
  let tabBusy = Promise.resolve();   // 擷取一次只做一個（藏宿主、放標記不能重疊）
  let tabWatching = false;     // 「使用者動了」的監聽掛著沒（只在有分頁畫面的紀錄時掛）
  let grabEnd = null;          // 擷取進行中：模組出錯停用時用它恢復宿主
  // 跟讀（plans/yakuru-page-follow.md）：null＝沒在跟讀。{ anchors（這一輪翻過或試過的元素）, region（閱讀區：翻好的頁靜止時所在的
  // 視窗位置的聯集）, size（region 記下時的視窗寬高 { vw, vh }）, root（閱讀器容器：開始時的 anchors 往上找的祖先，null＝沒有；只給 followGone 用）,
  // navLeft（換網址後還要複查閱讀器在不在的取樣輪數）,
  // pos（anchor → 上一輪取樣時的可見方框 { box, round }）,
  // seen（元素 → 處理過的畫面鍵）, last（元素 → 最近一次有效取樣 { key, round }）, round, at（上次取樣時間）, misses, tipped, tab（有 tab 類的 anchor）,
  // pair（WeakSet：靠「跨頁的另一半」進來的元素；不再拿來當配對的依據，見 followPairs）}
  let follow = null;
  let followPend = null;       // 這次 Alt+P 因為快取說關而沒進跟讀：{ ents, picks, vw, vh }，等讀回的設定（followSettings）
  let blindAsk = null;         // 跟讀剛因為讀不到而結束、已提示按 Alt+P：那幾張讀不到的元素（下一次 togglePage 用掉；換網址、出錯清掉）
  let tipFn = null;            // 懸浮球旁的小提示（web.tip；沒有懸浮球就不顯示）

  function pageKey() { return location.pathname + location.search; }
  function uiLang() { return pickUiLang(view.uiLang || readStored('uiLang', ''), navigatorLang()); }

  // 例外一律收在這裡：記一行、換回原圖、拿掉自己的東西、圖片翻譯停到重新整理
  function g(fn, label) {
    return function guarded(...args) {
      if (dead) return undefined;
      try {
        return fn.apply(this, args);
      } catch (e) {
        if (!dead) {
          diag('img-error', { where: label, message: errMsg(e) });
          try { clearAll(); } catch (_) { /* 忽略 */ }
          dead = true;
          try { tabCleanup(); } catch (_) { /* 忽略 */ }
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

  // ---- 請求：選項物件與標頭用無原型物件；通行碼送出當下才讀、不留（同反白翻譯）----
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

  // ---- 宿主：按鈕與狀態框共用一個 closed shadow root（第一次要出按鈕才掛）----
  function ensureHost() {
    if (host) {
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
    host = h;
    doc.documentElement.appendChild(h);
    diag('img-host', { action: 'mount' });
    return true;
  }

  function mk(tag, cls) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  function px(el, k, v) { el.style.setProperty(k, `${Math.round(v * 10) / 10}px`); }
  function show(el, on) { el.classList[on ? 'remove' : 'add']('off'); }
  function urlOf(img) { return String(img.currentSrc || img.src || ''); }

  // X：<img> 透明、前一個兄弟的背景是同一張圖 → 回那個兄弟（譯圖換在它的背景上；修訂 12）
  function bgSibling(img, cs) {
    const sib = cs && String(cs.opacity) === '0' ? img.previousElementSibling : null;
    const s = sib ? computed(sib) : null;
    return s && sameImageFile(s.backgroundImage, urlOf(img)) ? sib : null;
  }

  // 能不能出按鈕：載入完成、http(s) 非 SVG（伺服器收內容時 blob: 也算）、看得到（透明的只收 X 結構）、不在 Prime Video 播放器裡、寬高都夠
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
  // 伺服器確定不收內容（舊伺服器）＝新來源整個不出現（anyContent：使用者動手的那一下例外，交給重讀的設定決定）
  function contentOk() { return anyContent || content !== '0'; }
  function withAnyContent(fn) {
    anyContent = true;
    try { return fn(); } finally { anyContent = false; }
  }

  // 伺服器收不收內容：照設定回應的 meta 記下來（GM 儲存，別的分頁也看得到）；回 '1'｜'0'
  function noteContent(meta) {
    rechecked = true;
    const can = isObj(meta) && meta.imageContent === true ? '1' : '0';
    if (can !== content) { content = can; try { putStored(IMAGE_CONTENT_KEY, can); } catch (_) { /* 存不了不影響 */ } }
    return can;
  }

  // 記著舊伺服器、游標第一次經過新來源的候選：重讀一次設定（伺服器可能已經更新）；收了就重跑這一格，出按鈕或選單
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

  // 游標底下的圖：最多往下看 12 層、穿過透明的覆蓋層（X 的連結）；遇到別的模組的宿主或不透明的元素 → 沒有
  function findAt() {
    if (tagOf(mv.target) === 'IMG') return (lastHit = mv.target);
    const el = scan(mv.x, mv.y);
    lastHit = el;
    return el && el.id === IMAGE_HOST_ID ? SELF : (tagOf(el) === 'IMG' ? el : null);
  }

  // 由上往下的第一個「圖、自己的宿主或擋住的元素」；全是透明的回 null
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

  // 會擋住下面東西的元素：影片／畫布／框架／對話框，或有底色（半透明也算）、背景圖（找圖與 canvas 疊層的遮擋共用）
  function opaque(el, cs) {
    const bg = cs ? String(cs.backgroundColor || '') : '';
    return /^(VIDEO|CANVAS|IFRAME|EMBED|OBJECT|DIALOG)$/.test(tagOf(el))
      || !!(bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) || !!(cs && cs.backgroundImage && cs.backgroundImage !== 'none');
  }

  // ---- 游標 ----
  function onMove(e) {
    if (!e || e.isTrusted !== true) return;
    mv = { x: e.clientX, y: e.clientY, target: e.target, drag: !!e.buttons };   // 拖曳中不出新按鈕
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
    // 游標在自己的按鈕上：以按鈕的 pointerenter／leave 為準（宿主是 pointer-events:none）
    if (onBtn || found === SELF || (found && found === hovered && ent)) return cancelHide();
    // 換過圖、在翻的那張（網址已是譯圖或背景已換）照樣出按鈕，才按得到「原」
    if (found && !mv.drag && ((ent && ent.phase !== 'idle') || eligible(found)) && ensureHost()) {
      cancelHide();
      const prev = hovered;
      hovered = found;
      if (prev) unhovered(prev);
      if (!ent) addEnt(found);
      else place(ent);
      return wake();
    }
    if (hovered && hideTimer === null) {
      hideTimer = setTimeout(g(() => { hideTimer = null; const p = hovered; hovered = null; unhovered(p); }, 'img-hide'), 150);
    }
  }

  function cancelHide() {
    clearTimeout(hideTimer);
    hideTimer = null;
  }

  // 游標離開（150ms 後）：只有按鈕的收掉；在翻、換過圖、有狀態框的留著（按鈕藏不藏由 place 決定）
  function unhovered(img) {
    const ent = ents.get(img);
    if (ent && ent.phase === 'idle' && !ent.st) drop(ent);
    else if (ent) place(ent);
    wake();
  }

  // ---- 一張圖的按鈕、狀態框 ----
  // kind：沒給＝游標按鈕（一般網址或 blob: 的 <img>）；翻譯畫面這一頁另外給 canvas／bg、讀不到像素改用分頁畫面的 tab
  function addEnt(img, kind) {
    const k = kind || (isEligibleImageUrl(urlOf(img)) ? 'img' : 'blob');
    const ent = { img, kind: k, src: srcKeyOf(img, k), sib: null, phase: 'idle', btn: mk('div', 'btn'), st: null, stTimer: null, req: null, handle: null, my: 0, swap: null, blob: null, ov: null };
    if (k === 'canvas') Object.assign(ent, { cw: img.width, ch: img.height, sig: null, sigAt: 0 });
    if (k === 'tab') Object.assign(ent, { sig: null, crop: null, tabAsk: false, sent: false });
    ent.btn.setAttribute('role', 'button');   // 不給 tabindex：焦點不會落到宿主上
    ent.btn.addEventListener('pointerdown', g(stop, 'img-press'));
    ent.btn.addEventListener('mousedown', g(stop, 'img-press'));
    ent.btn.addEventListener('click', g((e) => {
      stop(e);
      if (e.isTrusted !== true || ents.get(img) !== ent || ent.phase === 'loading') return;
      if (ent.phase === 'done') restore(ent);
      else activate(ent);
    }, 'img-click'));
    ent.btn.addEventListener('pointerenter', g(() => { onBtn = ent; cancelHide(); }, 'img-enter'));
    ent.btn.addEventListener('pointerleave', g(() => { onBtn = null; }, 'img-leave'));
    ent.onLoad = g(() => check(ent), 'img-load');
    img.addEventListener('load', ent.onLoad);
    rootEl.appendChild(ent.btn);
    ents.set(img, ent);
    label(ent);
    place(ent);   // 同一格就放好位置（不先閃在左上角）
    return ent;
  }

  // 來源的比對值：img／blob 是網址、bg 是計算樣式的 background-image、canvas 與 tab 沒有（看寬高與簽章）
  function srcKeyOf(el, kind) {
    if (kind === 'canvas' || kind === 'tab') return '';
    if (kind === 'bg') { const cs = computed(el); return cs ? String(cs.backgroundImage || '') : ''; }
    return urlOf(el);
  }

  // 原圖換了沒：img／blob 比網址、bg 比 background-image、canvas 比寬高，再看簽章——只在請求進行中或有疊層時、
  // 每 PAGE_SIG_MS 取樣一次（force：裝上譯圖之前，當場取樣）；還沒擷取（沒有簽章）時只看寬高。
  // tab（讀不到像素、從分頁畫面擷取）：只能看 canvas 的寬高與方框大小有沒有變，基準是裁切那一格記下的——在那之前（等允許、等版面穩定）
  // 響應式閱讀器會照分享列出現後的視窗重設尺寸，不算換圖；內容換了沒在裝上之前由 tabRecheck 再驗、之後靠「使用者動了」。
  // 只拍閱讀器容器生效中，每一輪取樣逐張比過底下（limJudgeAll）：判成換了（limChanged）就算換了；位置動了不算（照現在的方框裁）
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
    try { s = sigOf(el); } catch (_) { s = null; }   // 讀不到了（例如換成跨來源的頁）＝換了
    return pageSigChanged(s, ent.sig);
  }

  // 按下與點擊都不讓網頁收到（X 不開燈箱、連結不觸發）；只認使用者親手按的（click 裡看 isTrusted）
  function stop(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  function label(ent) {
    const lang = uiLang();
    const done = ent.phase === 'done';
    ent.btn.textContent = done ? (lang === 'en' ? '↺' : '原') : (lang === 'en' ? 'T' : (lang === 'ja' ? '訳' : '譯'));
    ent.btn.classList[ent.phase === 'loading' ? 'add' : 'remove']('ld');
    ent.btn.setAttribute('title', t(done ? 'imgOriginal' : 'imgTranslate', lang));
  }

  // 收掉一張：作廢請求、換回原圖、拿掉按鈕／狀態框、拆 load 監聽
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
  }

  // 圖被移除 → 收掉；換過圖的：網站動了我們寫的任何一項（或節點被換掉）→ 收掉、不再干預；
  // 還沒換的：網址變了（換圖）→ 收掉。換過圖、游標不在上面、沒有狀態框的不必重新定位（canvas 疊層例外：每格跟著原圖）
  // canvas／bg／tab：疊層還在、原圖換了（翻頁）一律算 swapped
  function check(ent) {
    if (ent.img.isConnected === false) return drop(ent, 'removed');
    const page = ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab';
    if (ent.phase === 'done' ? swapChanged(ent) : srcChanged(ent)) return drop(ent, ent.phase === 'done' && !page ? 'site' : 'swapped');
    if (ent.phase !== 'done' || ent.ov || hovered === ent.img || ent.st || onBtn === ent) place(ent);
  }

  // 有按鈕、狀態框或換過的圖、或在跟讀時才逐格檢查；都沒了就停
  function wake() {
    if (!loopRaf && (ents.size || follow) && raf) loopRaf = raf(g(tick, 'img-tick'));
  }

  // 只拍閱讀器容器生效中：跟讀的取樣改由 limRound 每格帶動（見 limRound）
  function tick(ts) {
    loopRaf = 0;
    if (navCheck()) return;
    for (const ent of [...ents.values()]) check(ent);
    watchTab();
    if (tab && tab.lim) limRound(tab, frameNow(ts));
    else followTick();
    wake();
  }

  // 站內換頁（pathname＋search 變了；不包裝 history）：全部作廢、換回原圖。
  // 跟讀中：閱讀器還在（followHere）→ 繼續，處理過的紀錄清掉（換頁前送出、被這次清掉的那一頁要能再翻），並排下一格（tick 在這裡
  // 就返回、不會走到 wake）；接下來兩輪取樣再各判一次（網站常在 popstate 之後才把閱讀器拿掉、淡出：見 followTick）。不在 → 靜靜結束。
  // 安全方向：判斷有疑義一律結束跟讀——結束只是使用者要再按一次 Alt+P，誤判成還在則新頁面落在舊閱讀區的圖（輪播、橫幅）
  // 會被當成下一頁一直自動翻、默默用掉圖片翻譯。
  // 已知不處理（往安全那邊錯＝結束）：⑬ 每翻一頁改一次網址的閱讀器，換網址時與之後兩輪裡翻過的元素沒有一個看得到
  //（元素回收、一頁一個元素、淡出換頁、連容器一起重建）——和「離開閱讀器、舊頁面藏著留在文件裡」分不出來
  function navCheck() {
    const k = pageKey();
    if (k === page) return false;
    page = k;
    followPend = null;
    blindAsk = null;
    clearAll('nav');
    if (follow) {
      if (!followHere()) followEnd('nav');
      else {
        follow.seen = new WeakMap();
        follow.last = new WeakMap();
        follow.navLeft = 2;
        follow.misses = 0;   // 放慢取樣時也要在一秒內複查
        wake();
      }
    }
    return true;
  }

  // 閱讀器還在（換網址時與之後兩輪用）：至少一個 anchor 連著、沒被藏起來（含透明度與 visibility）、經祖先裁切與視窗後還有面積
  function followHere() {
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    return [...follow.anchors].some((el) => el.isConnected !== false && followShown(el) && !!followClip(el, vw, vh));
  }

  // 按鈕在圖片可見框的右上角、狀態框在可見框中央。可見框＝方框（X 是背景兄弟）∩ 包含塊鏈上 overflow 不是 visible 的祖先
  //（各軸分開）。absolute 的包含塊是最近的定位祖先、fixed 是視窗，遇到 transform、filter、contain、will-change 等的祖先也以它為包含塊（pageContainingBlock）
  function place(ent) {
    const img = ent.img;
    const cs = computed(img);
    const sib = ent.sib || (ent.kind === 'img' ? bgSibling(img, cs) : null);
    const box = (sib || img).getBoundingClientRect();
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    const { left: l, top: t, right: rr, bottom: bb } = clipBoxOf(sib || img, box, sib ? computed(sib) : cs);
    const vis = rr > l && bb > t && rr > 0 && bb > 0 && l < vw && t < vh;
    const bl = Math.min(rr, vw) - 32;
    const bt = Math.max(t, 0) + 6;
    show(ent.btn, vis && (ent.phase === 'loading' || hovered === img || !!ent.st));
    px(ent.btn, 'left', bl);
    px(ent.btn, 'top', bt);
    if (ent.st) {
      show(ent.st, vis);
      px(ent.st, 'left', (Math.max(l, 0) + Math.min(rr, vw)) / 2);
      px(ent.st, 'top', (Math.max(t, 0) + Math.min(bb, vh)) / 2);
    }
    if (ent.ov) placeOverlay(ent, cs, sib ? null : box, { left: l, top: t, right: rr, bottom: bb }, vis, vw, vh);
  }

  // 元素的可見框（還沒和視窗相交）：方框 ∩ 包含塊鏈上 overflow 不是 visible 的祖先（各軸分開）。box 是元素的方框、cs 是它的計算樣式。
  // absolute 的包含塊是最近的定位祖先、fixed 是視窗，遇到 pageContainingBlock 認的祖先也以它為包含塊（按鈕位置與「翻譯畫面這一頁」的面積共用）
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

  // canvas 疊層每格跟著原圖：content-box、裁切、視窗、object-fit／object-position、transform 的縮放（旋轉、skew 不處理）；
  // 原圖或祖先透明度連乘到 0 就藏，其餘畫布一律不透明（見 opacityChain）。
  // 被網站元素擋住的地方挖空、整個擋住就藏；遮擋只在版面變了、有觸發（occGen）或有動畫元素壓在畫布上時重取。畫的參數沒變就不重畫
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
        // 畫不出來（例如 GPU 的 context 掉了）：只收掉這張、提示不允許，不讓整個圖片翻譯停用
        diag('img-canvas', { ok: false, where: 'draw' });
        return idle(ent, 'imgBlocked');
      }
      ov.key = key;
    }
    show(c, !ent.held);   // 跟讀中藏起來的 tab 疊層（等看有沒有換頁）每格都維持藏著，只有 followShow 放行
    return undefined;
  }

  // 縮放倍率：畫面上的大小 ÷ 版面上的大小（offsetWidth 量不到當 1）
  function boxScale(el, box) {
    const ow = finiteOr(el.offsetWidth, 0);
    const oh = finiteOr(el.offsetHeight, 0);
    return { kx: ow > 0 && box.width > 0 ? box.width / ow : 1, ky: oh > 0 && box.height > 0 ? box.height / oh : 1 };
  }

  // 疊層要的原始大小與擺法：<img> 是 naturalWidth／Height＋object-fit／object-position；canvas 是 width／height（canvas 也吃
  // object-fit）；背景圖是載入後的自然尺寸＋background-size／position 對應過來的值（條件不再成立＝null，不猜位置）；
  // tab 是從分頁畫面裁下的內容區，原樣蓋回同一個內容區（fill）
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

  // 原圖與祖先（到 body）的 opacity 連乘：canvas 不在原圖的祖先底下，連乘到 0（網站把圖淡出藏起來）時畫布也要藏。
  // 連乘大於 0 時畫布刻意維持不透明、不跟著原圖淡：原圖還在畫布底下，畫布若照 0.5 畫，看到的是 0.5 譯圖疊 0.25 原圖，
  // 原文會透出來——「不透出原文」和「跟原圖一樣透明」數學上無法同時做到，取前者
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

  // 疊層上要挖空的方框（與 canvas 範圍相交的部分）；某一個蓋滿整個 canvas → null（整張藏）。在 canvas 範圍取網格點
  //（間距從 32px 起，點數超過 400 就逐 px 放大間距），每點由上往下最多看 12 層，順序固定：跳過自己的宿主 → 跳過原圖的祖先
  //（在原圖後面）→ 碰到原圖＝這點沒擋 → 碰到擋住的元素（完全透明的不算）＝記下它的方框。
  // 都沒碰到（原圖 pointer-events:none 時清單裡沒有原圖）＝這點不算擋
  // unhit：來源本身命中不到（翻譯畫面這一頁挑到的 pointer-events:none 來源）——清單裡沒有原圖的點分不出哪些在它上面、
  // 哪些在後面，一律不算擋（整張畫；網站蓋在上面的介面會被譯圖蓋住）
  function occluders(img, lay, unhit) {
    const [L, T] = [lay.left, lay.top];
    const [R, B] = [L + lay.width, T + lay.height];
    // 一軸的點：兩端內縮 2px、等距；太窄就只取中間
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

  // 狀態框：key＝提示鍵（null 收起）；loading＝前面加轉圈；params＝提示裡的 {名稱} 代入值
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
    ent.st.textContent = t(key, uiLang(), params);
  }

  // 回到原圖的狀態；有提示鍵就在圖中央顯示（1.5 秒起、長訊息照字數延長，期間按鈕留著）
  function idle(ent, key) {
    ent.phase = 'idle';
    ent.auto = false;
    ent.req = null;
    ent.handle = null;
    undoSwap(ent);
    label(ent);
    setStatus(ent, key || null, false);
    if (key) {
      const ms = Math.min(4000, Math.max(IMG_FAIL_MIN_MS, ent.st.textContent.length * 70));
      ent.stTimer = setTimeout(g(() => { setStatus(ent, null); idle(ent); }, 'img-tip'), ms);
    }
    if (!key && hovered !== ent.img) drop(ent);
    else place(ent);
    watchTab();
  }

  function restore(ent) {
    diag('img-toggle', { to: 'original' });
    idle(ent);
  }

  // ---- 按「譯」：讀設定（每次）→ 用新設定重判 → 交件 ----
  function activate(ent) {
    const my = ++seq;
    ent.my = my;
    ent.phase = 'loading';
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
    callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：使用者有動作了，順便查新版（外層自己節流）
    if (!pairedOrigin() || readCredential() === '') return idle(ent, 'notPaired');
    ent.req = imgRequest('GET', '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (ent.my !== my) return;
      ent.req = null;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      diag('img-settings', { ok: out.ok, status: Number(r.status) || 0, issue: out.ok ? null : out.issue });
      if (!out.ok) { idle(ent, out.issue); followUnsure('settings'); return undefined; }
      // 回應裡的 settings 含通行碼：只抽需要的欄位（白名單），原始回應不留
      const settings = r.json.settings;
      view = imageSettingsView(settings);
      try { putStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings))); } catch (_) { /* 存不了不影響 */ }
      try { const ui = uiLangToStore(settings, readStored('uiLang', '')); if (ui) putStored('uiLang', ui); } catch (_) { /* 存不了不影響 */ }
      // 伺服器收不收圖片內容（記下來：舊伺服器之後連 blob 圖的按鈕與選單都不出，直到使用者動手時重讀到收）
      const can = noteContent(r.json.meta);
      followSettings(ent);
      if (!view.known) return idle(ent, 'serverOutdated');
      if (view.enabled === false) return idle(ent, 'imgOff');
      if (siteDisabled(location.hostname, view.disabledSites)) return idle(ent);
      if (ent.kind !== 'img' && can !== '1') return idle(ent, 'serverOutdated');
      // 讀設定期間換頁、換圖、圖被移除，或新設定下不合格（例如最小尺寸變大）→ 不交件
      if (navCheck()) return;
      check(ent);
      if (ents.get(ent.img) !== ent) return;
      const page = ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab';
      if (!(page ? pageEligible(ent.img, ent.kind === 'bg' ? 'bg' : 'canvas') : eligible(ent.img))) return idle(ent);
      send(ent, my);
    });
  }

  function send(ent, my) {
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
    // 回應回來時：已經收掉、重按過、換頁了 → 丟棄
    const live = () => ent.my === my && ents.get(ent.img) === ent && !navCheck();
    const body = noProto();
    body.targetLang = view.targetLang;
    body.pageOrigin = location.origin;
    body.maxBlocks = IMAGE_MAX_BLOCKS;   // 宣告收得下 200 塊（沒宣告的舊腳本伺服器只給 80 塊）
    if (ent.kind === 'img') {
      ent.sib = bgSibling(ent.img, computed(ent.img));   // X：譯圖換在背景兄弟上（換了之後就認不出來，先記住）
      body.url = imageRequestUrl(ent.src);
      followSaw(ent, ent.src);
      return post(ent, body, live);
    }
    // 新來源：擷取（讀像素、簽章、編碼；tab 從分頁畫面裁切）→ 交內容。擷取期間收掉、重按、換頁 → 丟棄
    const t0 = performance.now();
    (ent.kind === 'tab' ? tabCapture(ent, live) : capture(ent)).then(g((cap) => {
      if (!live()) { if (cap && cap.ref) release(cap.ref); return; }
      if (cap.issue) {
        diag('img-capture', { ok: false, kind: ent.kind, issue: cap.issue });
        // 跟讀自動開始的那一張在擷取時不是整張看得到（讀設定的空檔版面動了）：看不到就等——不提示、不記成處理過，
        // 回到整張看得到、穩定之後下一輪再試（followOne 要整張看得到才取得到鍵）。手動按的照舊提示
        if (cap.issue === 'imgTabPartly' && ent.auto && follow) { follow.seen.delete(ent.img); return idle(ent); }
        return idle(ent, cap.issue);
      }
      if (ent.kind === 'canvas') { ent.sig = cap.sig; ent.sigAt = performance.now(); }
      if (ent.kind === 'bg') { ent.nw = cap.nw; ent.nh = cap.nh; }
      // sigVia：簽章是哪一路拍的（'lim'＝只拍閱讀器容器、'full'＝整個分頁；跨路比對用）。限制路拍的：留下送出去的那張當基準圖（ref，
      // 只露出一部分時比同一截用），這一刻起算有效判定（limOkAt；見 limValid），驗過的動作算到擷取那次等待的 ping（limOkSince；見 limUnchecked）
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

  // 交件 → 等結果 → 換圖或疊層
  function post(ent, body, live) {
    const t0 = performance.now();
    if (ent.kind === 'tab') ent.sent = true;
    ent.handle = transport.send(body, { urgent: true, deadlineMs: view.timeoutMs });
    // 等待文案依已等時間更新（修訂 8）：15 秒起改成「圖片字多，翻譯中…（已等 N 秒）」，之後每 5 秒更新。
    // 秒數取「計時器排的」與「實際經過的」較大者（背景分頁的計時器會被延後）。計時器掛在 ent.stTimer：
    // 狀態框換掉或收起（setStatus）、收掉這張（drop）時一起清掉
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
      diag('img-result', { ok: !!res, ms: Math.round(performance.now() - t0), blocks: res ? res.blocks.length : null, cached: v.cached === true, partial });
      if (!res) return idle(ent, 'selFailed');
      if (!res.blocks.length) return idle(ent, partial ? 'imgPartial' : 'imgNoText');   // 部分結果卻一塊譯文都沒有：不說「沒有要翻的字」
      if (!res.rendered) return idle(ent, 'serverOutdated');   // 舊伺服器：只有文字框、沒有譯圖
      ent.handle = null;
      swapIn(ent, res, live);
    }, 'img-result'), g((err) => {
      if (!live()) return;
      const e = isObj(err) ? err : {};
      diag('img-result', { ok: false, ms: Math.round(performance.now() - t0), kind: e.kind || null, status: e.status || 0, code: e.code || null });
      idle(ent, imageOutcome(e));
    }, 'img-result'));
  }

  // ---- 換圖 ----
  // 譯圖的 Blob（blob 網址與 canvas 備援共用；建不出來回 null）
  function blobOf(rendered) {
    try {
      if (typeof Blob !== 'function' || typeof atob !== 'function') return null;
      const bin = atob(rendered.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: rendered.mediaType });
    } catch (_) { return null; }
  }

  // 候選網址：blob（建得出來才有）→ data。blob 用完要收回
  function candidates(rendered, blob) {
    const out = [];
    try {
      if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') out.push({ url: URL.createObjectURL(blob), blob: true });
    } catch (_) { /* 建不了 blob 就只試 data */ }
    out.push({ url: `data:${rendered.mediaType};base64,${rendered.base64}`, blob: false });
    return out;
  }

  function revoke(u) {
    try { URL.revokeObjectURL(u); } catch (_) { /* 已收回 */ }
  }

  // 用獨立的 <img>（不放進網頁）載入候選網址，decode 成功才算（網站的安全政策擋掉 blob:／data: 時會失敗）；逾時 5 秒
  function probe(u, cb) {
    const im = doc.createElement('img');
    let settled = false;
    let timer = null;
    const finish = g((ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cb(ok);
    }, 'img-probe');
    timer = setTimeout(() => finish(false), IMG_PROBE_MS);
    im.setAttribute('src', u);
    if (typeof im.decode === 'function') im.decode().then(() => finish(true), () => finish(false));
    else {
      im.addEventListener('load', () => finish(true));
      im.addEventListener('error', () => finish(false));
    }
  }

  // 依序驗證候選網址，第一個成功的拿來換；都不行 → 一般 <img> 改畫在 canvas 疊層上（X 的背景兄弟不做），
  // 再不行 → 保留原圖、提示這個網站不允許
  // canvas、背景圖與 tab：不改網頁元素，一律走疊層
  function swapIn(ent, res, live) {
    const blob = blobOf(res.rendered);
    const t0 = performance.now();
    if (ent.kind === 'canvas' || ent.kind === 'bg' || ent.kind === 'tab') {
      if (makeBitmap && blob) return swapCanvas(ent, res, blob, live, t0, 0);
      diag('img-swap', { ok: false, tried: 0, kind: 'canvas' });
      return idle(ent, 'imgBlocked');
    }
    const list = candidates(res.rendered, blob);
    const next = (i) => {
      if (i >= list.length) {
        if (!ent.sib && makeBitmap && blob) return swapCanvas(ent, res, blob, live, t0, list.length);
        diag('img-swap', { ok: false, tried: list.length });
        return idle(ent, 'imgBlocked');
      }
      const c = list[i];
      probe(c.url, (ok) => {
        const alive = live();
        if (c.blob && (!ok || !alive)) revoke(c.url);
        if (!alive) { for (const rest of list.slice(i + 1)) if (rest.blob) revoke(rest.url); return; }
        if (!ok) return next(i + 1);
        for (const rest of list.slice(i + 1)) if (rest.blob) revoke(rest.url);
        applySwap(ent, c, res.width, res.partial === true);
        diag('img-swap', { ok: true, kind: c.blob ? 'blob' : 'data', ms: Math.round(performance.now() - t0) });
      });
    };
    next(0);
  }

  function closeBitmap(bmp) {
    try { if (bmp && typeof bmp.close === 'function') bmp.close(); } catch (_) { /* 已收回 */ }
  }

  // canvas 備援：譯圖解碼成 bitmap（網站的安全政策管不到）→ 畫在宿主裡的 canvas。解碼完成的回呼不包 g()
  //（模組已停用時 g() 直接返回，bitmap 會漏收）：交給 ent.ov 之前任何一步不成或出錯，都先收回 bitmap 再走失敗路徑；
  // 交給 ent.ov 之後由 undoSwap 收回。解碼期間收掉、重按、換頁、圖被移除、網站換圖 → 收回 bitmap、不掛、不記成功
  // 裝上之前再驗一次來源（canvas 當場重新取樣比簽章、bg 比樣式、<img> 比網址）：送出之後原圖換了（翻頁）→ 不裝、照「原圖換了」收掉；
  // 開始解碼前驗一次、解碼完成後真正放上去之前再驗一次。
  // tab：讀不到網頁的像素，解碼好了之後再取一格分頁畫面（tabRecheck）：方框動了或簽章變了＝原圖換了、收掉；
  // 取不到畫面就不裝。結果回來之前 bitmap 一律由這裡收回
  function swapCanvas(ent, res, blob, live, t0, tried) {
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
            applyCanvas(ent, canvas, ctx, bmp, res.partial === true);
            // 第一次畫就失敗（place 裡已收掉、提示過）→ 不記成功
            if (ent.ov && ent.ov.bitmap === bmp) diag('img-swap', { ok: true, kind: 'canvas', ms: Math.round(performance.now() - t0) });
            return undefined;
          }
        }
      } catch (_) { /* 走下面的失敗路徑 */ }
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

  // 逐項記下原值（有沒有這個屬性、原本的值）與寫入後讀回的值，再換：
  // X → 背景兄弟的 background-image；一般 <img> → <picture> 裡每個 <source> 的 srcset 拿掉、img 的 sizes 拿掉、
  // srcset 換成帶密度的譯圖（密度≈1 就拿掉）、src 換成譯圖
  // partial：字太多、有些塊沒翻——換上之後在圖中央提示幾秒（譯圖留著）
  function applySwap(ent, c, fileW, partial) {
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
      setAttr(img, 'srcset', d === 1 ? null : `${c.url} ${d}x`);
      setAttr(img, 'sizes', null);
      setAttr(img, 'src', c.url);
    }
    ent.swap = items;
    ent.blob = c.blob ? c.url : null;
    finishDone(ent, partial);
  }

  // 有畫布才看：DOM 變動（document 的 childList／attributes／subtree）、捲動（捕獲，含捲動容器）、縮放視窗、
  // 滑到的元素換了（mouseover／mouseout；:hover 選單不改 DOM、只在這時變）→ occGen +1、下一格重取遮擋；
  // CSS 動畫／transition 開始 → 元素在 anim 的計數 +1，結束或取消 −1、到 0 才拿掉並再重取一次（transitionstart 不聽：
  // 同一個屬性 transitionrun 已經來過一次）。畫布全收掉就 disconnect、拿掉監聽、清空 anim（不用計時器）
  const OCC_DOC = Object.freeze(['mouseover', 'mouseout']);
  const ANIM_START = Object.freeze(['transitionrun', 'animationstart']);
  const ANIM_END = Object.freeze(['transitionend', 'transitioncancel', 'animationend', 'animationcancel']);
  const OCC_OPTS = { capture: true, passive: true };
  const onOcc = g(() => { occGen++; }, 'img-occ');
  const onAnimStart = g((e) => {
    const el = e && e.target;
    if (el && el.nodeType === 1 && !/^yakuru-/.test(el.id)) anim.set(el, (anim.get(el) || 0) + 1);   // 自己的宿主（按鈕轉圈）不算
  }, 'img-anim');
  const onAnimEnd = g((e) => {
    const el = e && e.target;
    const n = anim.get(el);
    if (!n) return;   // 沒看到開始（畫布出現前就在跑）的不管
    if (n > 1) anim.set(el, n - 1);
    else { anim.delete(el); occGen++; }
  }, 'img-anim');

  // 這張畫布這格要不要因為動畫重取：有動畫元素的框壓在畫布上 → 要；上一格壓著、這格離開（或被網站移除）→ 再取一次補回挖空。
  // 只有畫布外的動畫（載入圈、輪播）時只量它們的框、不呼叫 elementsFromPoint。每張畫布記下上一格壓著的元素
  function animMoved(ov, lay) {
    const prev = ov.animOver || null;
    if (!anim.size && !prev) return false;
    const now = new Set();
    let need = false;
    for (const el of [...anim.keys()]) {
      if (el.isConnected === false) {   // 被網站移除、收不到結束事件的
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
    if (prev) for (const el of prev) if (!now.has(el) && !anim.has(el)) need = true;   // 壓著的時候結束了（結束時本來也會重取一次）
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
      } catch (_) { /* 看不了 DOM：仍有捲動、游標、動畫與版面變化觸發 */ }
    } else {
      try { if (occMo) occMo.disconnect(); } catch (_) { /* 已停 */ }
      anim.clear();
    }
    win[op]('scroll', onOcc, OCC_OPTS);
    win[op]('resize', onOcc, { passive: true });
    for (const type of OCC_DOC) doc[op](type, onOcc, OCC_OPTS);
    for (const type of ANIM_START) doc[op](type, onAnimStart, OCC_OPTS);
    for (const type of ANIM_END) doc[op](type, onAnimEnd, OCC_OPTS);
  }

  // canvas 備援換上：記下原圖來源的快照（網站換圖就收掉）、canvas 掛進宿主（.ov 的層級低於按鈕與狀態框），第一次定位前先藏。
  // 網頁的 canvas 與背景圖沒有屬性快照（snap: null）：換頁看來源簽章／background-image（srcChanged）
  function applyCanvas(ent, canvas, ctx, bitmap, partial) {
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
    finishDone(ent, partial);
  }

  // 換好之後（網址或 canvas）：按鈕變「原」；partial：字太多、有些塊沒翻——在圖中央提示幾秒（譯圖留著）
  function finishDone(ent, partial) {
    ent.phase = 'done';
    setStatus(ent, null);
    if (partial) {
      setStatus(ent, 'imgPartial', false);
      ent.stTimer = setTimeout(g(() => { setStatus(ent, null); place(ent); }, 'img-partial'), IMG_PARTIAL_MS);
    }
    label(ent);
    place(ent);
  }

  const currentOf = (it) => (it.prop ? it.el.style.getPropertyValue(it.prop) : it.el.getAttribute(it.name));

  // 網站動了我們寫的任何一項（或那個節點已不在網頁上）；X 另外看透明 <img> 的來源是不是當初請求的那張、
  // 背景兄弟是不是同一個節點（X 重用節點換圖時可能只換 img、不動背景的 inline 樣式）
  // canvas 疊層：圖的網址變了，或 <img> 的 src／srcset、<picture> 裡 <source> 的 srcset 被網站改了（或節點不在了）；
  // 網頁的 canvas／背景圖：來源簽章或 background-image 變了（srcChanged）
  function swapChanged(ent) {
    if (ent.ov) return srcChanged(ent) || (!!ent.ov.snap && ent.ov.snap.some((it) => it.el.isConnected === false || it.el.getAttribute(it.name) !== it.val));
    if (ent.sib && (urlOf(ent.img) !== ent.src || ent.img.previousElementSibling !== ent.sib)) return true;
    return (ent.swap || []).some((it) => it.el.isConnected === false || currentOf(it) !== it.wrote);
  }

  // 只寫回「目前值仍是我們寫的」項目（網站改過的保留）；blob 收回；canvas 疊層拿掉、bitmap 收回
  function undoSwap(ent) {
    if (ent.ov) {
      const ov = ent.ov;
      ent.ov = null;
      try { ov.canvas.remove(); } catch (_) { /* 已不在 */ }
      closeBitmap(ov.bitmap);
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
    ent.blob = null;
  }

  function setSitePlayerOpen(open) {
    playerOpen = open === true;
    if (playerOpen) { clearAll('player'); followEnd('off'); }
  }

  // ---- 讀像素（翻譯畫面這一頁）：一律畫到自己新建的 canvas 再讀；絕不對網頁的 canvas 呼叫 getContext（會搶走它的繪圖環境）----
  function scratch(w, h) {
    const c = doc.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) throw new Error('no 2d context');
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff';   // 透明的地方當白底（JPEG 沒有透明；簽章與上傳的圖一致）
    x.fillRect(0, 0, w, h);
    return { c, x };
  }
  function release(c) { c.width = 0; c.height = 0; }

  // 來源簽章：src（網頁的 canvas、<img> 或自己的擷取 canvas）整張縮成 PAGE_SIG_SIDE 見方 → 灰階。
  // 被跨來源圖污染的來源在 getImageData 丟 SecurityError（由呼叫端分辨）。part＝[x, y, w, h]：只縮來源的這一塊（來源的像素）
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

  // 要畫的來源與原始大小：canvas 是 width／height、blob 圖是 naturalWidth／Height；背景圖用獨立的 <img> 載入同一個 blob: 網址
  //（不放進網頁），decode 成功才照它的自然尺寸畫，載不進來回 null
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

  // 一次擷取、同一份畫面：來源整張畫到自己的 canvas（縮到伺服器 render 收得下），簽章與上傳的 JPEG 都從這一份算，不再回頭讀網頁的元素。
  // 回 { sig, b64, bytes, q, w, h, nw, nh }，讀不到回 { issue: 提示鍵 }：被跨來源保護或一片同色（canvas）＝imgPageUnreadable、
  // 背景圖載不進來＝imgFetch、降了畫質還是太大＝imgTooLarge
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

  // JPEG：PAGE_JPEG_QUALITY 依序試，第一個不超過 PAGE_MAX_BYTES 的就用；都超過＝圖片太大
  function encode(c, i) {
    return new Promise((resolve) => {
      try { c.toBlob((b) => resolve(b || null), 'image/jpeg', PAGE_JPEG_QUALITY[i]); } catch (_) { resolve(null); }
    }).then((b) => {
      if (!b) return { issue: 'imgPageUnreadable' };
      if (b.size > PAGE_MAX_BYTES) return i + 1 < PAGE_JPEG_QUALITY.length ? encode(c, i + 1) : { issue: 'imgTooLarge' };
      return b.arrayBuffer().then((buf) => ({ b64: bytesToBase64(new Uint8Array(buf)), bytes: b.size, q: PAGE_JPEG_QUALITY[i] }));
    });
  }

  // ---- 翻譯畫面這一頁：挑元素 ----
  // 新來源能不能當候選：伺服器收內容、不在 Prime Video 播放器裡、看得到、canvas 有大小／背景圖符合 pageBgSource、寬高都到最小尺寸
  function pageEligible(el, kind) {
    if (!contentOk() || inPlayer(el)) return false;
    const cs = computed(el);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || String(cs.opacity) === '0')) return false;
    if (kind === 'canvas' ? !(tagOf(el) === 'CANVAS' && el.width > 0 && el.height > 0) : !pageBgSource(cs)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= view.minSize && r.height >= view.minSize;
  }

  // 元素是哪一種候選：合格的 <img>（一般網址 img、blob: 的 blob）、canvas、blob: 背景圖的 bg；都不是回 null
  function pageKindOf(el) {
    const tag = tagOf(el);
    if (tag === 'IMG') return eligible(el) ? (isEligibleImageUrl(urlOf(el)) ? 'img' : 'blob') : null;
    if (tag === 'CANVAS') return pageEligible(el, 'canvas') ? 'canvas' : null;
    return pageEligible(el, 'bg') ? 'bg' : null;
  }

  // 一個格點上由上往下第一個候選：沿用 scan 的穿透規則（透明的覆蓋層穿過去、不透明的東西或不合格的圖擋住）；
  // 自己的宿主（按鈕、疊層）與別的模組的宿主（懸浮球）不擋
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

  // 命中測試找不到的 canvas／<img>（閱讀器把 canvas 與祖先設成 pointer-events:none：elementsFromPoint 的清單裡沒有它）：
  // 列舉文件裡的（不進 shadow root），照同樣的尺寸、看得到的面積、看得到（checkVisibility 連 visibility、opacity）與資格篩；
  // 在自己可見中心點的命中清單裡 → 照格點的穿透／遮擋規則；不在清單裡而且 pointer-events 是 none → 判斷不了遮擋，直接當候選。
  // 不為了命中測試改網頁元素的樣式或屬性
  function pageUnhit(vw, vh, found) {
    let list = [];
    try { list = doc.querySelectorAll('canvas, img') || []; } catch (_) { return; }
    for (const el of list) {
      if (found.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width >= view.minSize && r.height >= view.minSize)) continue;
      const v = clipBoxOf(el, r, computed(el));   // 看得到的面積與中心點照可見框（祖先 overflow 裁掉的不算；checkVisibility 不管裁切）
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

  // 挑元素（不讀像素）：格點命中的＋命中測試找不到的，照看得到的面積由大到小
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

  // 挑到的候選 → 最多 PAGE_MAX_ITEMS 個。canvas 先取簽章：被跨來源保護＝留著、標成讀不到；
  // 一片同色（還沒畫、空白頁）＝不算候選（不佔名額）。讀得到的簽章帶在候選上（sig；跟讀直接拿來比，不再讀第二次像素）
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

  // 在翻的取消、翻好的還原（和按鈕的「原」相同）
  function stopEnt(ent) {
    if (ent.phase === 'done') return restore(ent);
    ent.my = ++seq;   // 進行中的回呼一律作廢
    for (const h of [ent.req, ent.handle]) if (h && typeof h.abort === 'function') h.abort();
    diag('img-toggle', { to: 'original' });
    return idle(ent);
  }

  // 畫面上（視窗裡看得到）在翻或翻好的。翻好的疊層藏著（來源被網站藏起來、被別張 canvas 蓋住——一張翻頁時換到另一張的閱讀器）
  // 不算：使用者看不到譯圖，按 Alt+P 要翻看得到的那張，不是還原看不到的
  function pageActive(vw, vh) {
    return [...ents.values()].filter((e) => e.phase !== 'idle' && pageVisibleArea(e.img.getBoundingClientRect(), vw, vh) > 0
      && !(e.phase === 'done' && e.ov && e.ov.canvas.classList.contains('off')));
  }

  // 翻譯畫面這一頁：畫面上已有在翻或翻好的（任何一種來源）、或正在等使用者允許分享分頁 → 全部還原（等待中的要求作廢、
  // 分享中的分頁畫面停掉）；否則把格點挑到的候選各按一次「譯」——讀不到像素的走分頁畫面（pageTab），並開始跟讀（設定沒關時）。
  // 跟讀中一律走還原、結束跟讀（不看 pageActive：沒有字的那一頁之後、兩頁之間、疊層藏著時它是空的）。
  // 回 'off'（停用、全螢幕、站內播放器）｜'restored'｜'started'｜'none'（沒有候選）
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
    // 記著舊伺服器：照「收」挑；挑到新來源的各按一次「譯」，按下去重讀設定——收了照常送、仍不收在圖上提示伺服器太舊
    const pick = () => (content === '0' ? withAnyContent(() => pageCandidates(vw, vh)) : pageCandidates(vw, vh));
    // 跟讀剛因為讀不到而結束、提示了請按 Alt+P（followBlind），而且那幾張還是讀不到的候選：這一下照開始處理（讀不到的請分享），
    // 不因為跨頁另一頁的譯圖還在而變成還原；已經在翻或翻好的維持原樣、不重送。只用一次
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
    // 讀不到像素的（被跨來源圖污染的 canvas）：最上層而且瀏覽器能分享分頁 → 走分頁畫面；不然照舊提示讀不到
    const viaTab = askScreen && win.top === win.self ? picks.filter((p) => p.unreadable) : [];
    for (const p of picks) {
      if (viaTab.includes(p)) continue;
      if (keep && ents.get(p.el) && ents.get(p.el).phase !== 'idle') continue;
      const ent = ents.get(p.el) || addEnt(p.el, p.kind);
      ent.unhit = p.unhit === true;   // 來源本身命中不到：疊層的遮擋取樣用（見 occluders）
      if (p.unreadable) idle(ent, 'imgPageUnreadable');
      else activate(ent);
    }
    if (viaTab.length) pageTab(viaTab, trigger, vw, vh);
    // 快取說關：記下這次是手動開始的，讀回的設定說開就在那時進跟讀（followSettings）
    followPend = null;
    if (view.follow !== false) followStart(picks, vw, vh);
    else followPend = { ents: new Set(picks.map((p) => ents.get(p.el)).filter(Boolean)), picks, vw, vh };
    wake();
    return 'started';
  }

  // ---- 跟讀（plans/yakuru-page-follow.md）：Alt+P 翻了畫面上的圖之後，畫面上的圖一換、新的一頁穩定了就自動翻；再按 Alt+P 結束 ----
  // 至少一張真的開始翻（或在等分享分頁的允許）才開始。這批候選＝anchors、看得到的方框聯集＝閱讀區（region）；讀得到的這一頁先記成處理過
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

  // 結束跟讀。toggle（再按 Alt+P）由 togglePage 自己收；其他：藏著的 tab 疊層——補看中的顯示回來、使用者動過的照沒在跟讀時的規則收掉；
  // 已經沒有在等或在用的 tab 紀錄 → 停掉串流。串流結束造成的在懸浮球旁提示一次
  // 只拍閱讀器容器的限制只在跟讀開著時存在：toggle（接著整個收掉、停串流）只還原 isolation、拿掉 ping；其他解除限制，
  // 而且解除了的話剩下翻好的 tab 紀錄照沒在跟讀時「使用者動了」的規則收掉（限制期間的使用者動作舊路沒看到，留著可能是舊譯圖蓋新頁）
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

  // 讀回設定時（每次「譯」）：設定關了、功能停用、這個網站停用、舊伺服器 → 結束；第一次確認開著 → 懸浮球旁提示一次。
  // 這次 Alt+P 因為快取說關而沒進跟讀（followPend）：是那次開始的其中一張、讀回來說開 → 這時才進跟讀；說關 → 意圖丟掉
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
    if (tipFn) { try { tipFn(key); } catch (_) { /* 提示不了不影響 */ } }
  }

  // 擷取完成（或交網址）時記下這一頁的畫面鍵：同一頁之後不再自動翻
  function followSaw(ent, key) {
    if (follow && key) follow.seen.set(ent.img, key);
  }

  // 「處理過」只算還留著結果的：譯圖因為換頁、元素被移除而收掉（swapped／site／removed），或請求沒做完就被使用者的動作收掉（user）
  // → 這一頁不再算處理過，翻回來（或畫面其實沒換）照穩定規則再翻。翻失敗／沒有字（idle）的不動：同一頁不重試。
  // site＝網站動了我們換上的圖：網址和處理過的相同＝網站把原圖改回來（在跟我們搶），不清，不然會一直重翻
  function followForget(ent, why) {
    if (!follow || ent.phase === 'idle') return;
    if (why === 'user' ? ent.phase === 'done' : !['swapped', 'site', 'removed'].includes(why)) return;
    const seen = follow.seen.get(ent.img);
    if (why === 'site' && seen !== undefined && !followDiff(seen, srcKeyOf(ent.img, ent.kind) || '')) return;
    follow.seen.delete(ent.img);
  }

  // 候選看得到的方框（可見框 ∩ 視窗）
  function followBox(p, vw, vh) {
    const v = p.view || p.rect;
    return { left: Math.max(v.left, 0), top: Math.max(v.top, 0), right: Math.min(v.right, vw), bottom: Math.min(v.bottom, vh) };
  }

  // 元素在組合樹上的祖先（由近到遠；shadow root 走到它的 host），到 html 為止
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

  // 子元素數（元素是 shadow host 時算 shadow root 裡的：頁面放在 shadow 裡的閱讀器）
  function followKids(n) {
    const box = n.shadowRoot || n;
    return box.children ? box.children.length : 0;
  }

  // 閱讀器容器（開始跟讀時定一次，之後自動開始的頁不改；只給 followGone 判斷閱讀器還在不在，不參與閱讀區的幾何）：
  // 多個 anchor＝組合樹上最近的共同祖先；一個＝往上走、跳過只有一個子元素的外包層，取第一個有兩個以上子元素的祖先。
  // 走到 body／html（anchors 直接放在頁面主體裡）＝沒有容器（null）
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

  // 沒被藏起來（display:none、visibility:hidden、透明度 0，含祖先）。沒有 checkVisibility 的舊瀏覽器只看元素自己的計算樣式
  //（祖先藏起來的分不出來＝⑮；display:none 的方框沒有面積，呼叫端另外看方框，仍會當成不在）
  function followShown(el) {
    try {
      if (typeof el.checkVisibility === 'function') return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
      const s = computed(el);
      return !s || (s.display !== 'none' && s.visibility !== 'hidden' && s.visibility !== 'collapse' && !(s.opacity !== '' && s.opacity !== undefined && Number(s.opacity) === 0));
    } catch (_) { return true; }
  }

  // 閱讀器不見了（每輪取樣看，和網址無關）：有容器 → 容器斷開或被藏起來；沒有容器 → 不判（anchors 直接在 body 底下時，
  // 舊的一頁被移除、新的一頁換上來是正常翻頁，和閱讀器關掉分不出來，交給閱讀區的規則）。不看容器的幾何：軌道整條平移出畫面、
  // 子元素全是絕對定位而高度 0 的容器都不算不見。
  // 容器是 display:contents（沒有自己的方框，checkVisibility 對它一律回 false、裡面的頁照樣看得到）→ 改看它往上第一個有方框的祖先
  //（容器本身仍是 root：它被移除照樣算不見）
  function followGone() {
    const root = follow.root;
    if (!root) return false;
    if (root.isConnected === false) return true;
    const box = [root, ...followUp(root)].find((n) => (computed(n) || {}).display !== 'contents');
    return !!box && !followShown(box);
  }

  // 元素看得到的方框（和候選同一套：方框 ∩ 祖先 overflow 裁切 ∩ 視窗）；沒有面積（方框歸零、被裁掉、整個在視窗外）＝null。
  // part＝看得到的面積 ÷ 方框在視窗裡的面積（只量被祖先裁掉多少；在視窗外的部分不扣——直向捲動的長頁本來就只露出一段）
  function followClip(el, vw, vh) {
    const r = el.getBoundingClientRect();
    const c = clipBoxOf(el, r, computed(el));
    const box = { left: Math.max(c.left, 0), top: Math.max(c.top, 0), right: Math.min(c.right, vw), bottom: Math.min(c.bottom, vh) };
    if (!(box.right > box.left && box.bottom > box.top)) return null;
    const area = pageVisibleArea(box, vw, vh);
    return { box, area, part: area / Math.max(pageVisibleArea(r, vw, vh), area) };
  }

  // 這一輪的範圍＝閱讀區（region）∪ 還連著、看得到的 anchors 現在看得到的方框；回 { range, taken（看得到的 anchors 蓋住閱讀區的比例）}。
  // 閱讀區一定算進去：閱讀器會把元素搬位置、回收再用，畫面上看得到的 anchors 可能只是這一跨頁的其中一張（另一張是沒翻過的元素），
  // 只看 anchors 會把另一張擋在範圍外、永遠不翻。
  // 閱讀區跟著頁面走。可以算位置的 anchor：沒被藏起來、在視窗裡的部分至少一半沒被祖先裁掉（滑出閱讀器容器、停在容器外的不算）、
  // 看得到的面積到視窗的 PAGE_MIN_VIEW；它和緊鄰上一輪取樣的可見方框相同＝靜止。移動中的位置（滑動動畫經過的地方）不會兩輪相同，不會留下來。
  // - 視窗寬高和記下閱讀區時不同 → 舊座標作廢，閱讀區改成這一輪靜止的那幾張（不看有沒有譯圖：跨頁裡沒有字、失敗、還在翻的那一張
  //   也是閱讀器的一個位置，只算翻好的它會掉）；可以算位置的全都靜止了才記下新的寬高，還有在動的下一輪再重算一次；
  //   這一輪一張都沒有靜止 → 留著舊的，等它們停下來。
  // - 視窗沒變 → 只把翻好（done）的靜止位置併進去：沒有字、失敗的頁被閱讀器搬到別處停著（⑤ 的同類）不擴大閱讀區。
  // 安全方向：判斷有疑義一律往「不翻」——範圍與閱讀區併入用嚴的量法（被裁掉、藏著的不算），閱讀區被佔著（taken）用寬的量法
  //（方框還在閱讀區上就算佔著，藏在原位、被祖先裁掉也算），寧可少翻一張也不把閱讀區外的圖當成下一頁。
  // 已知不處理（往安全那邊錯＝不翻）：
  //  ① 視窗改大小時閱讀器把所有頁面元素重建在新位置（沒有一個 anchor 留下）→ 之後的頁不翻；
  //  ② 單頁變跨頁、先穩定的那張已經翻好，另一張晚 1 秒以上才出現 → 晚的那張不翻；
  //  ③ 翻好的頁一直有 1 px 以上的動畫 → 視窗改大小後閱讀區不更新；
  //  ⑧ 封面藏在原位（visibility:hidden／透明度 0、不移除）、下一頁變跨頁 → 兩張新元素各只有一半在閱讀區，不翻（藏在原位的仍算佔著閱讀區；
  //     改成不算，關閉時只藏起來的閱讀器底下和閱讀區重疊 25% 的大圖會開始翻）；
  //  ⑪ 視窗沒變時，沒有字、失敗的頁被搬到新位置停著 → 新位置不併進閱讀區（下一頁那一側不翻）；
  //  ⑬ 每翻一頁改一次網址的閱讀器，換網址時與之後兩輪裡翻過的元素沒有一個看得到（元素回收、一頁一個元素、淡出換頁、
  //     連容器一起重建）→ 跟讀結束（見 navCheck）；
  //  ⑭ 翻頁時把閱讀器容器整個換掉（不改網址；含容器只找到那一頁的外包層、外包層隨翻頁被移除）→ 結束（見 followGone）；
  //  ⑮ 沒有 checkVisibility 的舊瀏覽器分不出祖先藏起來的元素（當成看得到；見 followShown）。
  // 已知不處理（往危險那邊錯＝多翻）：
  //  ⑤ 翻好的頁整個停在別處 2 次取樣以上再回來 → 那個位置留在閱讀區；
  //  ⑥ 滑動動畫進行中，翻過的元素經過的位置暫時算在範圍裡（原本就有）；
  //  ⑦ 閱讀器容器裡不是漫畫頁的大圖（章末廣告頁之類）會當成一頁翻；
  //  ⑯ 不改網址就把閱讀器藏起來（收合祖先、搬到視窗外；不是移除、不是 display:none／透明）而新內容出現在舊閱讀區 → 會被翻，
  //     直到換網址或再按 Alt+P；
  //  ⑰ 沒有容器（頁面元素直接在 body 底下）、換網址一秒以後網站才移除頁面元素 → 閱讀區算空出來，落在閱讀區的大圖會翻；
  //  ⑱ 閱讀區還是單頁寬時，和屬於這一輪的頁左右緊鄰、同大小、上緣對齊的同一種元素其實不是漫畫頁（並排的廣告、單頁輪播露出的
  //     下一頁）→ 當成跨頁的另一半翻（見 followPairs；只多一張，不連鎖）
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
      // 方框完全不在視窗裡（回收在視窗外、翻過去的頁）：不必再查藏不藏、裁切（省每輪的計算樣式）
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

  // 兩個方框一樣（每邊差不到 1 px）
  function followSame(a, b) {
    return ['left', 'top', 'right', 'bottom'].every((k) => Math.abs(a[k] - b[k]) < 1);
  }

  // 這張候選屬不屬於這一輪：anchors 本身；或看得到的方框有一半以上在範圍裡；或閱讀區空出來了（看得到的 anchors 蓋不到閱讀區的一半：
  // 翻好的頁被拿走、換成新元素）而且它至少 FOLLOW_FILL 落在閱讀區裡、也至少蓋住閱讀區的 FOLLOW_FILL（單頁封面 → 跨頁的兩張新元素）
  function followMine(p, vw, vh, range, free) {
    if (follow.anchors.has(p.el)) return true;
    const box = followBox(p, vw, vh);
    if (followShare(box, range) >= 0.5) return true;
    return free && followShare(box, follow.region) >= FOLLOW_FILL && followShare(follow.region, box) >= FOLLOW_FILL;
  }

  // 跨頁的另一半：rest（followMine 不收的候選）裡，和這一輪屬於閱讀區的頁 M 左右並排的同款（同一種元素＋followBeside）→ 也算這一輪的。
  // M＝判成這一輪的候選（mine），或顯示著譯圖的 anchor（翻好、疊層沒藏、看得到）；幾何一律用看得到的方框（方框 ∩ 祖先裁切 ∩ 視窗）。
  // 為什麼要：單頁開始時閱讀區只有那一頁的範圍，之後翻到跨頁，另一半和閱讀區重疊 0，範圍與「閱讀區空出來」的規則都收不到它
  //（comic-walker：單頁在閱讀器左半，跨頁的右頁永遠不翻）。進來之後照常要連兩輪穩定才啟動、啟動後成為 anchor，
  // 翻好停下來由 followRange 把閱讀區擴大到整個跨頁。不要求它在 follow.root 裡（單一 anchor 算出來的容器可能只是那一頁的外包層）。
  // 防連鎖（安全方向）：靠這條規則進來的元素（follow.pair）不當 M；閱讀區已經有 M 的 FOLLOW_PAIR_SPAN 倍寬（已經是跨頁）不配對；
  // 沒有閱讀區不配對。不遞移：同一輪剛配對到的不當 M。
  // 一個 M 最多收一張另一半：同一個 M 符合的候選不只一張（左右兩側都有緊鄰的同款）＝有疑義，這個 M 一張都不收（不挑一邊）。
  // 一張候選同時緊鄰兩個 M（夾在兩頁中間）：每個 M 各自照上一條判，任一個 M 只有它這一張就收（同一張只收一次）
  // 已知不處理（往危險那邊錯＝多翻）：⑱ 閱讀區還是單頁寬時，和閱讀區那一頁緊鄰、同大小、上緣對齊的同一種元素其實不是漫畫頁（見 followRange）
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

  // 兩個畫面鍵不同：簽章照 pageSigChanged、字串照 !==
  function followDiff(a, b) {
    return typeof a === 'string' || typeof b === 'string' ? a !== b : pageSigChanged(a, b);
  }

  // 候選的畫面鍵：讀得到的 canvas＝pageCandidates 算好的簽章；讀不到的＝從分享中的串流看（沒有串流、沒有整張看得到＝null）；
  // img／blob／bg＝來源字串（<img> 沒載完不是候選）。null＝這一輪拿不到
  function followKey(p) {
    if (p.kind === 'canvas') {
      if (!p.unreadable) return p.sig || null;
      return askScreen && win.top === win.self ? tabPeek(p.el) : null;
    }
    return srcKeyOf(p.el, p.kind) || null;
  }

  // 取樣（掛在 tick 裡、用 performance.now() 比；沒有計時器）：平常每 PAGE_SIG_MS 一次，連續 FOLLOW_MISS_MAX 次沒有候選改成 FOLLOW_IDLE_MS。
  // 和 Alt+P 同一套挑候選，只留屬於這一輪的（followMine，加上跨頁的另一半 followPairs）；新的一頁穩定了就照 Alt+P 的做法啟動
  // forced：只拍閱讀器容器生效中由 limRound 指定的時刻跑（不照自己的節流；tab 類的鍵只在取樣時刻拿得到，見 tabPeek）
  function followTick(forced) {
    if (!follow) return;
    const now = performance.now();
    if (!forced && now - follow.at < (follow.misses >= FOLLOW_MISS_MAX ? FOLLOW_IDLE_MS : PAGE_SIG_MS)) return;
    follow.at = now;
    if (playerOpen || doc.fullscreenElement || view.enabled === false || siteDisabled(location.hostname, view.disabledSites)) { followEnd('off'); return; }
    // 閱讀器還在不在是狀態、不只是換網址那一刻的事：每輪看容器（followGone）；換網址之後的兩輪再各判一次 followHere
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
    const cands = all.filter((p) => mine.includes(p) || pairs.has(p));   // 照候選原本的順序
    follow.misses = cands.length ? 0 : follow.misses + 1;
    const go = [];
    for (const p of cands) {
      followOne(p, round, now, go);
      if (!follow) return;
    }
    // 閱讀區不在這裡改：啟動時可能還在滑動（位置不算數）；翻好、停下來之後由 followRange 併進去。
    // 同一次換頁裡先穩定的那一張單獨啟動，也不會把閱讀區縮成只有它（另一張下一輪才穩定，要還在範圍裡）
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
      ent.auto = true;   // 跟讀自動開始的（擷取時不是整張看得到 → 不提示、等下一輪；idle 時清掉）
      activate(ent);
    }
    diag('img-follow', { auto: true, n: go.length });
  }

  // 一張候選這一輪：有作用中的紀錄就不動（換頁由 check 收掉；分享分頁的疊層照補看的時間表藏起來）——藏著的 tab 紀錄例外。
  // 「穩定」＝這一輪和緊鄰的上一輪取到同一個鍵；和處理過的不同而且穩定＝新的一頁 → 放進 go
  function followOne(p, round, now, go) {
    const el = p.el;
    const ent = ents.get(el);
    const held = !!ent && ent.kind === 'tab' && ent.phase === 'done' && ent.held === true;
    // 只拍閱讀器容器生效中，已送出的 tab 紀錄顯示或藏起來看這一輪的逐張判定（limJudgeAll；沒換的當場顯示回來），這裡不看鍵、不補看。
    // 判成換了的等 check 收掉：先記下這一輪的鍵，收掉之後緊鄰的下一輪就算穩定、照常翻新的一頁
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
    // 讀不到像素的（鍵從分享的分頁畫面看）、我們的提示框正蓋在這張上（翻完沒有字、失敗），而且有處理過的鍵要比：
    // 分頁畫面裡有提示框，和擷取時（tabGrab 先藏宿主）記下的不能比——這一輪不看，等提示收起（idle 的計時器收掉紀錄）再照常比。
    // 沒有處理過的鍵（送出前被作廢，followForget／tabAbandon 已清掉）不用比，照常看、穩定就重試
    // 只拍閱讀器容器生效中不用跳過：提示框在容器外、不在影格裡
    if (ent && ent.st && p.unreadable && follow.seen.has(el) && !(tab && tab.lim)) return;
    if (p.unreadable && !followCanPeek()) { followBlind(el, round); return; }
    const key = followKey(p);
    if (!key) return;
    const prev = follow.last.get(el);
    follow.last.set(el, { key, round });
    const stable = !!prev && prev.round === round - 1 && !followDiff(prev.key, key);
    if (held) {
      const changed = followDiff(key, ent.sig);
      // 跨路（鍵和擷取時的基準一個是限制後拍的、一個是整個分頁拍的；兩路裁切可能差一列）：判成沒換要緊鄰兩輪都這樣才換基準，
      // 換基準之前不算數（繼續藏著）。判成換了照換了處理
      const via = p.unreadable && tab && tab.lim ? 'lim' : 'full';
      if (!changed && p.unreadable && ent.sigVia && ent.sigVia !== via) {
        const n = via === 'lim' ? tab.lim.n : round;
        const x = ent.xSame;
        ent.xSame = { via, n };
        if (!(x && x.via === via && x.n === n - 1)) return;
        Object.assign(ent, { sig: key, sigVia: via, xSame: null });
        if (via !== 'lim') refDrop(ent);   // 基準換成整頁路的：限制路的基準圖用不到了
      }
      if (!changed && !tabMovedFrom(ent)) {
        if (ent.peeking || now - ent.heldAt >= FOLLOW_HOLD_MS) followShow(ent, now);
        return;
      }
      ent.peeking = false;
      if (!stable) return;
      drop(ent, 'swapped');   // 內容沒換、只是方框動了也照「原圖換了」收掉；處理過的紀錄由 followForget 清掉，同一頁再翻一次
    }
    const seen = follow.seen.get(el);
    if (seen !== undefined && !followDiff(seen, key)) return;
    if (stable) go.push({ p, key });
  }

  // 讀不到像素的候選現在看得到內容嗎：分享中的分頁畫面還開著（或正在等使用者允許）
  function followCanPeek() {
    return !!askScreen && win.top === win.self && (!!tabAsk || (!!tab && tab.track.readyState !== 'ended'));
  }

  // 屬於這一輪的候選讀不到、又沒有分享中的分頁畫面（開始時的頁讀得到，之後換上被跨來源圖污染的 canvas）：
  // 同一張連續兩輪 → 結束跟讀、懸浮球旁提示一次——能分享（最上層、瀏覽器支援）說請按 Alt+P（之後按一次就照一般開始的流程請分享），
  // 不能說讀不到。安全方向：不自動請分享（會跳出瀏覽器的視窗），也不讓跟讀開著卻永遠不翻
  function followBlind(el, round) {
    const prev = follow.blind.get(el);
    follow.blind.set(el, round);
    if (prev !== round - 1) return;
    const share = !!askScreen && win.top === win.self;
    followEnd('unreadable');
    if (share) blindAsk = [el];   // 照提示按的那一下要請分享，不能被跨頁另一頁還在的譯圖變成還原（見 togglePage）
    tipBall(share ? 'imgTabUseKey' : 'imgPageUnreadable');
  }

  // 分享分頁：使用者動了 → 疊層藏起來等看有沒有換頁（不收掉）；重新計時、補看重來
  function followHold(ent, now) {
    Object.assign(ent, { held: true, heldAt: now, peeking: false, shownAt: 0, peekN: 0 });
    if (follow) follow.last.delete(ent.img);
    if (ent.ov) show(ent.ov.canvas, false);
  }

  // 藏著的疊層顯示回來。不是補看造成的＝從這一刻起算補看的時間表
  function followShow(ent, now) {
    const peek = ent.peeking === true;
    Object.assign(ent, { held: false, peeking: false });
    if (!peek) Object.assign(ent, { shownAt: now, peekN: 0 });
    place(ent);
  }

  // 顯示回來之後第 2／5／10 秒各補看一次：藏起來，下一輪看一格（和原頁相同 → 立刻顯示回來）。
  // 只拍閱讀器容器生效中不補看：每一輪都比過底下，拿不到判定的那一輪已經藏起來
  function followPeek(ent, now) {
    if (tab && tab.lim) return;
    if (!ent.shownAt || !(ent.peekN < FOLLOW_PEEKS.length) || now - ent.shownAt < FOLLOW_PEEKS[ent.peekN]) return;
    ent.peekN++;
    Object.assign(ent, { held: true, peeking: true });
    follow.last.delete(ent.img);
    if (ent.ov) show(ent.ov.canvas, false);
  }

  // 元素現在的方框和擷取那一格的差超過 TAB_FULL_TOL（同 tabRecheck 的規則）
  function tabMovedFrom(ent) {
    const a = ent.at;
    if (!a) return true;
    const r = ent.img.getBoundingClientRect();
    return [r.left - a.left, r.top - a.top, r.width - a.width, r.height - a.height].some((d) => !(Math.abs(d) <= TAB_FULL_TOL));
  }

  // ---- 讀不到畫面的閱讀器：請瀏覽器分享這個分頁（plans/yakuru-tab-capture.md）----
  // 每一張都要整張看得到（不然提示 imgTabPartly、不擷取）。已有分享中的分頁畫面 → 直接照「譯」的流程（讀設定 → 擷取 → 交件）；
  // 沒有：Alt+P 與面板列（使用者手勢）在這個事件處理函式裡同步向瀏覽器要；選單沒有可靠的手勢 → 提示請按 Alt+P、不要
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
    for (const tr of list || []) { try { if (tr && typeof tr.stop === 'function') tr.stop(); } catch (_) { /* 已停 */ } }
  }
  function tracksOf(stream) {
    try { return stream && typeof stream.getTracks === 'function' ? [...stream.getTracks()] : []; } catch (_) { return []; }
  }

  // 向瀏覽器要這個分頁的畫面：同步呼叫（要在使用者手勢的事件處理函式裡；回來的是 Promise，失敗要等它拒絕才知道，
  // 那時手勢可能已經過期，所以不換參數重試）。等待期間候選上顯示 imgTabAsk；要求帶遞增的編號，作廢的晚回來就停掉
  function tabRequest(list, trigger) {
    const id = ++tabSeq;
    let pending = null;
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

  // 使用者按了允許。編號已作廢（還原、再按一次、全螢幕、站內換頁）或候選都不在了 → 每一條 track 立刻停掉、不保留。
  // 模組停用、出錯也一樣：串流沒交給 tab 之前出任何事都停掉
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

  // 收下串流：先粗檢分享的是瀏覽器分頁（displaySurface），不是就停掉、提示選錯；是＝建自己的 <video>（不放進網頁）、
  // 聽 track 的 ended（使用者按「停止分享」）與網頁卸載，候選各照「譯」的流程開始。是不是「這個分頁」由每次擷取的校準標記確認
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
    try { const p = video.play(); if (p && typeof p.then === 'function') p.then(null, () => {}); } catch (_) { /* 播不了：擷取時等不到畫面，照讀不到處理 */ }
    tab = { stream, tracks, track, video, onEnd: g(() => tabStop('ended'), 'img-tab-ended'),
      lim: null, limPend: null, unlim: null, limK0: 0, limFails: 0, limNo: false, limBan: [], ping: null, vf: null, vfOn: false, vfcSeen: false };
    tabGone = '';
    track.addEventListener('ended', tab.onEnd);
    win.addEventListener('pagehide', onTabUnload);
    diag('img-page', { action: 'tab-ok', n: list.length });
    for (const e of list) activate(e);
    return true;
  }

  // 使用者按取消、拒絕，或瀏覽器不給（任何錯誤）：提示沒有取得許可、不重試；編號已作廢的不管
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

  // 跟讀還沒由讀回的設定確認過（tipped）就整批沒成（分享被取消、拒絕、選的不是瀏覽器分頁、讀不到設定）而且已經沒有在翻的：
  // 結束跟讀——不然下一次 Alt+P 會變成「結束跟讀」，而不是重新要求、重試
  function followUnsure(why) {
    if (![...ents.values()].some((e) => e.phase !== 'idle')) {
      if (follow && !follow.tipped) followEnd(why);
      else if (!follow) followPend = null;   // 等設定確認的意圖也一起丟掉
    }
  }

  // 等待中的要求作廢：還原、再按一次、全螢幕、站內換頁、模組出錯。候選回到原狀；之後才回來的串流由 tabGranted 停掉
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

  // 停掉分享中的分頁畫面（瀏覽器的「正在分享」提示跟著消失）：還原、track 結束、全螢幕、網頁卸載、分享的不是這個分頁、模組出錯
  // 當下限制生效：有還沒驗過的被略過動作（limUnchecked；翻好或等結果中）的照舊路「使用者動了」收掉——之後沒有串流能驗了
  function tabStop(why) {
    if (!tab) return;
    const t = tab;
    const limited = !!t.lim;   // 在 limEnd 清掉之前記下
    tab = null;
    tabGone = why;
    limEnd(t);   // 串流要停了：不解除限制，只還原 isolation、拿掉 ping
    try { t.track.removeEventListener('ended', t.onEnd); } catch (_) { /* 已拆 */ }
    stopTracks(t.tracks);
    try { t.video.srcObject = null; } catch (_) { /* 已清 */ }
    win.removeEventListener('pagehide', onTabUnload);
    diag('img-page', { action: 'tab-stop', why });
    if (limited) for (const ent of [...ents.values()]) if (ent.phase !== 'idle' && limUnchecked(ent)) drop(ent, 'user');
    // 跟讀中分享沒了（使用者停止分享、選錯分頁、網頁卸載、解除限制沒成而停掉）而且這一輪有 tab 類的 anchor：跟讀結束、提示一次
    if (follow && follow.tab && ['ended', 'wrong', 'unload', 'error', 'limit'].includes(why)) followEnd('stream');
  }
  const onTabUnload = g(() => tabStop('unload'), 'img-tab-unload');
  // 擷取時發現串流已經沒了：因為分享的不是這個分頁被停掉的照樣說選錯，其他說讀不到
  function tabLostKey() { return tabGone === 'wrong' ? 'imgTabWrong' : 'imgPageUnreadable'; }

  // 模組出錯停用：擷取中的先恢復宿主、等待中的作廢、串流停掉、拆「使用者動了」的監聽
  function tabCleanup() {
    follow = null;
    followPend = null;
    blindAsk = null;
    if (grabEnd) grabEnd();
    tabAsk = null;
    tabStop('error');
    watchTab();
  }

  // ---- 「使用者動了」＝分頁畫面擷取的譯圖收掉（讀不到底下有沒有換頁，用使用者的操作代替；會多收、保證不了不留舊譯圖）。
  // 只在有 tab 紀錄（擷取、交件中或疊層在）時掛 keydown／pointerdown／wheel；都沒了就拆
  const TAB_ACT_EVENTS = Object.freeze(['keydown', 'pointerdown', 'wheel']);
  const TAB_ACT_OPTS = { capture: true, passive: true };
  function tabLive() { return [...ents.values()].filter((e) => e.kind === 'tab' && e.phase !== 'idle' && !e.tabAsk); }
  // 還沒送出的（等版面穩定、讀設定、擷取中）不默默收掉：作廢、在圖上提示再按一次；已送出或疊層在的收掉。
  // 跟讀中疊層在的不收：藏起來，由跟讀從串流畫面看有沒有換頁（followOne）。
  // 只拍閱讀器容器生效中、這張有有效判定（最近一輪確實比過底下、沒換，見 limValid）的不藏也不收（kept）：底下換了由下一輪取樣收掉；
  // 略過的時刻記在 keptAt（下一輪比過沒換之前退回或停分享，照舊路「使用者動了」補處理，見 limUnchecked）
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

  // 還沒送出的 tab 紀錄（等允許之後、交件之前）
  function tabUnsent(ent) { return ent.kind === 'tab' && ent.phase === 'loading' && !ent.sent; }
  // 送出之前作廢一張：進行中的回呼丟棄、在圖上提示；沒有其他在等或在用的 tab 紀錄就停掉串流
  function tabAbandon(ent, key) {
    if (follow) follow.seen.delete(ent.img);   // 跟讀中：這一頁沒做完，畫面穩定後照常再翻
    ent.my = ++seq;
    for (const h of [ent.req, ent.handle]) if (h && typeof h.abort === 'function') h.abort();
    idle(ent, key);
    tabMaybeStop();
  }
  // 送出之前被收掉或作廢之後：已經沒有在等或在用（擷取、交件、疊層）的 tab 紀錄 → 串流停掉，不讓分享開著卻沒在用。
  // 跟讀中留著（看下一頁要用；跟讀結束時再判斷一次）
  function tabMaybeStop() {
    if (!tab || tabAsk || follow || [...ents.values()].some((e) => e.kind === 'tab' && e.phase !== 'idle')) return;
    tabStop('unsent');
  }
  function watchTab() {
    if (!dead && tab && tab.lim && !follow) limRelease(tab);   // 防線：跟讀已經不在、限制還在
    const want = !dead && tabLive().length > 0;
    if (want === tabWatching) return;
    tabWatching = want;
    for (const type of TAB_ACT_EVENTS) win[want ? 'addEventListener' : 'removeEventListener'](type, onTabAct, TAB_ACT_OPTS);
  }

  // 擷取一次只做一個：前一個做完（成功或失敗）才開始下一個
  function tabQueue(fn) {
    const run = tabBusy.then(fn);
    tabBusy = run.then(() => undefined, () => undefined);
    return run;
  }

  // 等版面穩定：連續兩格動畫幀視窗大小與這張的方框都不變（開始分享後多一條分享列，版面會位移）；最多 TAB_SETTLE_FRAMES 格，
  // 到了還在動就照當下的做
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

  // 元素現在的方框（複製下來，不留網頁給的物件）與內容區（裁切用的 CSS 方框）
  function tabBoxOf(el) {
    const r = el.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    const cs = computed(el);
    const { kx, ky } = boxScale(el, rect);
    return { rect, cs, box: imageContentBox(rect, cs, kx, ky) };
  }

  // 擷取一張：等版面穩定 → 重新挑一次候選（同步、不讀像素），還是要整張看得到 → 取一格分頁畫面：在真正裁切的那一格（標記已消失）
  // 同步重讀這張的方框、仍要整張看得到，照它裁出內容區 → 簽章（一片同色＝讀不到）→ JPEG。
  // 回 { sig, crop（裁切的 CSS 方框）, at（那一格的元素方框）, cw, ch（那一格的 canvas 寬高）, w, h, b64, bytes, q }，不成回 { issue }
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
      // 跟讀開著時這一次可以試著建立「只拍閱讀器容器」的限制（tryLim；見 tabGrab 的限制段）；via：這一格是哪一路拍的
      return tabGrab(read, live, { el: ent.img, tryLim: true }).then((out) => {
        if (out.issue) return out;
        const f = out.frame;
        const at = out.at;
        let sig = null;
        try { sig = sigOf(f.c); } catch (e) { release(f.c); throw e; }
        if (pageSigFlat(sig)) { release(f.c); return { issue: 'imgPageUnreadable' }; }
        return encode(f.c, 0).then((enc) => {
          // 限制路拍的：送出去的那張留著當基準圖（ref；send 記到紀錄上，收掉時放掉）
          const keep = out.via === 'lim' && !enc.issue;
          if (!keep) release(f.c);
          return enc.issue ? enc : Object.assign(enc, { sig, crop: at.box, at: at.rect, cw: at.cw, ch: at.ch, w: f.w, h: f.h, via: out.via || 'full', since: out.since, ref: keep ? f.c : null });
        }, (e) => { release(f.c); throw e; });
      });
    }));
  }

  // 裝上譯圖之前再驗一次：再取一格分頁畫面（這時還沒有疊層）；裁切那一格同步重讀元素的方框，和擷取時的差超過 TAB_FULL_TOL
  //（位置或大小變了）＝原圖換了；相同就照現在的方框裁、算簽章和擷取時比。
  // 回 'same'｜'changed'｜提示鍵（取不到畫面、分享的不是這個分頁）。
  // 只拍閱讀器容器生效中走限制後的軌道（不藏、不放標記）；這一路和擷取時不同（跨路）也照樣比簽章，不換基準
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
        // 限制後的軌道上版面一直在動、等不到靜止的一格（read 在這裡不會回 imgTabPartly）：驗不了＝當成換了（收掉、跟讀清掉處理過的紀錄，
        // 停下後再翻）。不往外當提示：整張其實看得到，提示「不是整張看得到」又留著處理過的鍵，這一頁就不會再翻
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

  // 藏起自己的東西：圖片模組的按鈕、狀態框、疊層（宿主本身留著放校準標記，層級暫時提到最高、不被網頁的浮層蓋住），
  // 懸浮球的宿主整個不顯示。回恢復用的函式（逐項寫回原值；任何一項失敗也繼續做完其他項）
  function tabHide() {
    const undo = [];
    const run = () => { for (const f of undo.splice(0).reverse()) { try { f(); } catch (_) { /* 繼續恢復其他項 */ } } };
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

  // 暫時改一項行內樣式（important），回恢復用的函式。擷取（tabHide）與解除限制（limOff）可能重疊（舊串流的解除還沒做完、新串流已經
  // 在擷取）：同一項共用一份「改之前的值」並計數，最後一個放手的才寫回原值——誰先放手都不會把另一個還在用的改回去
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

  // 校準標記：視窗一角、這一次的顏色（tabMarkSpots 的錨點；CSS 的 right／bottom 錨住視窗邊，版面變了也跟著）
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

  // 視窗內容區的寬高（不含捲軸；校準標記用 fixed 錨在它的四角）
  function viewSize() {
    const de = doc.documentElement;
    return { w: finiteOr(de && de.clientWidth, 0) || finiteOr(win.innerWidth, 0), h: finiteOr(de && de.clientHeight, 0) || finiteOr(win.innerHeight, 0) };
  }

  // 取一格分頁畫面、裁出 read 給的 CSS 方框：藏起自己的東西、四角放這一次顏色的標記 → 等標記出現在分頁畫面上（四個都對上＝分享的是
  // 這個分頁、座標換算也對）→ 拿掉標記 → 等標記消失的那一格（之後的畫面一定是藏好、沒有標記的）→ 裁切。
  // 新的一格：requestVideoFrameCallback 通知，或每兩格動畫幀看一次（沒有這個 API，或分離的 <video> 不通知時）；新不新由標記判斷。
  // 每一段最多等 TAB_FRAME_MS（動畫幀比時間）：標記段有看到新畫面卻對不上＝分享的不是這個分頁（停掉串流、imgTabWrong），
  // 其他（等不到新畫面、track 結束、候選作廢）＝讀不到。不論成功、失敗、丟例外，宿主都在 finally 恢復顯示、標記拿掉。
  // read：在要裁切的那一格同步呼叫，回 { box（裁切的 CSS 方框）, … } 或提示鍵（不裁、照提示收尾）。
  // 回 { frame: { c, w, h }, at（read 回的）, via }（呼叫端負責 release frame.c）或 { issue }。
  // 只拍閱讀器容器（opts：el＝要裁的元素、tryLim＝這次可以試著建立限制）：解除中先等解除完；生效中走 tabGrabLim（不藏、不放標記）；
  // 都沒有時照上面的舊路，四個標記都對上之後、跟讀開著而且這條串流還能試（limCan）→ 進限制段（limOpen；標記與藏著的宿主都留著），
  // 成功就直接用限制後的那一格（via 'lim'），失敗（解除了）拿掉標記照舊路裁；解除不成串流已經停了，照讀不到收尾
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
      let wrong = '';         // 標記段看到新的一格卻對不上：'ratio'（影片畫面比例和視窗不同）｜'mark'（四角讀不回這一次的顏色）
      let finished = false;
      let unhide = null;
      let dot = null;
      let est = null;         // 這次的限制段（limOpen）
      let note = '';          // 沒進限制段的原因（不支援、沒有合格的容器）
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
      const want = () => { try { if (hasVfc) v.requestVideoFrameCallback(onFrame); } catch (_) { /* 不通知就靠動畫幀 */ } };
      want();
      const step = () => {
        if (tab !== t || t.track.readyState === 'ended') return { issue: tabLostKey() };
        if (!live()) return FAIL;
        const now = performance.now();
        if (stage === 'lim') {   // 限制段：limOpen 自己數動畫幀、有上限；這裡只等它的結果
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
          try { n = sc ? markHits(v, sc, colors, dot) : 0; } catch (e) { if (isSecurityError(e)) return FAIL; throw e; }   // 瀏覽器不給讀分頁畫面＝讀不到，不停用模組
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

  // 分頁畫面的這一格 → 裁出 CSS 方框 box（視窗座標；sc＝tabScale 的倍率）畫到自己的 canvas（縮到伺服器 render 收得下）。
  // 擷取（tabGrab）與跟讀的看一眼（tabPeek）共用同一份換算。回 { c, w, h }（呼叫端 release）；裁切區是空的回 null。
  // lim：限制後的影格 { origin（影格左上角在視窗裡的位置）, k0（建立當下的整頁倍率：輸出縮回這個倍率，見 tabLimDims）}
  function tabCut(v, sc, box, lim) {
    const r = tabCropRect(box, sc, v.videoWidth, v.videoHeight, lim ? lim.origin : undefined);
    if (!r) return null;
    const d = lim ? tabLimDims(r.w, r.h, sc.sx, lim.k0) : pageScaleDims(r.w, r.h);
    if (!d) return null;
    const out = scratch(d.w, d.h);
    try { out.x.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, d.w, d.h); } catch (e) { release(out.c); throw e; }
    return { c: out.c, w: d.w, h: d.h };
  }

  // 跟讀：從還開著的串流看一眼元素目前的內容 → 32×32 簽章（判斷有沒有換頁，不送出：不放校準標記、不藏宿主）。
  // 串流不在、擷取進行中（宿主藏著、標記在）、元素沒有整張看得到、畫面比例不對、讀不到、一片同色 → null。
  // 解除限制中 → null；限制生效中：不看 grabEnd（不藏也不放標記），只在 limRound 的取樣時刻（那一格是這一輪開始等之後拍的）照那一格的
  // 倍率與原點裁，元素不在容器裡或不在影格裡 → null
  function tabPeek(el) {
    const t = tab;
    if (!t || t.unlim || t.track.readyState === 'ended') return null;
    const s = t.lim ? t.lim.sampling : null;
    if (t.lim ? !s : grabEnd) return null;
    const b = tabBoxOf(el);
    if (!tabFullyVisible(b.rect, clipBoxOf(el, b.rect, b.cs), finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0))) return null;
    if (s && !limInside(t.lim, el, b.box, s.V)) { s.outside = true; return null; }   // 跟讀要看的頁不在容器裡：這一輪做完就退回（limRound）
    if (s && s.keys.has(el)) return s.keys.get(el);   // 這一格剛在逐張判定裁過（同一格、同一份換算）
    const v = t.video;
    const sc = s ? s.k : tabScale(v.videoWidth, v.videoHeight, win.innerWidth, win.innerHeight);
    const f = sc ? tabCut(v, sc, b.box, s ? { origin: s.V, k0: t.limK0 } : undefined) : null;
    if (!f) return null;
    let sig = null;
    try { sig = sigOf(f.c); } catch (e) { if (!isSecurityError(e)) throw e; } finally { release(f.c); }
    return sig && !pageSigFlat(sig) ? sig : null;
  }

  // 讀回視窗四角的顏色：幾個對上這一組標記（colors；dot＝1×1 的讀色 canvas）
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
  // 跟讀開著時，把分享中的串流限制成只拍閱讀器容器（RestrictionTarget＋track.restrictTo）：Yakuru 的疊層、按鈕、懸浮球都在容器外、
  // 拍不進去，擷取、裝上前再驗、跟讀取樣都不藏東西、不放標記。容器是用規則挑的，挑完一律用狀態驗證（限制後的影格要合格、元素要在容器裡、
  // 堆疊環境要成立）；不合格就退回舊路（行為和沒有這個功能時相同），不靠多補規則。
  // 時間一律用動畫幀的時間戳累計比（沒有計時器）；我們呼叫的 API 都有上限（limWait），佇列不會被不回的 Promise 卡住。
  // 拍不拍得到新的一格靠自己製造重畫（ping：宿主裡 1×1 的元素換色；在容器外、拍不進去），新不新只看影格的 captureTime。
  // 安全方向：有疑義一律退回舊路（多藏一次、多翻一次），不讓舊譯圖蓋在新頁上、不停掉分享、不卡住佇列
  const PING_COLORS = Object.freeze(['rgb(1, 2, 3)', 'rgb(3, 1, 2)', 'rgb(2, 3, 1)']);   // 三個相近的顏色輪替（同一格切兩次也不會回到原值）
  const LIM_COUNTED = Object.freeze(['reject', 'timeout', 'silent', 'ratio', 'iso', 'gone', 'host', 'outside', 'moving', 'error']);
  const LIM_NEVER = Object.freeze(['unsupported', 'noeffect', 'nocapt']);   // 這條串流不再試

  function frameNow(ts) { return typeof ts === 'number' && Number.isFinite(ts) ? ts : performance.now(); }

  // 每格動畫幀同步呼叫 fn(時間戳)；回 undefined 以外的值就結束（Promise 的值）。等待一律在動畫幀裡同步看，不在之後的微任務裡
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

  // 有上限的等待：fn() 的 Promise 和動畫幀數的計時賽跑，累計超過 TAB_FRAME_MS → { timeout: true }；否則 { value } 或 { error }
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

  // 等待的起點（c＝{ start, prev }，每格動畫幀呼叫一次）：第一格、或和上一格隔超過 TAB_STALL_MS（頁面這段時間沒在畫）→ 從這一格重新起算。回 now
  function limSince(c, now) {
    if (c.start === null || now - c.prev > TAB_STALL_MS) c.start = now;
    c.prev = now;
    return now;
  }

  // 這條串流這次能不能試：跟讀開著、沒有生效中／建立中／解除中的限制、沒被判定不再試、失敗次數還沒滿
  function limCan(t) {
    return !!follow && !t.lim && !t.limPend && !t.unlim && !t.limNo && t.limFails < TAB_LIM_TRIES;
  }

  // 要試的容器：不支援（缺 RestrictionTarget、restrictTo 或 requestVideoFrameCallback）＝'unsupported'（這條串流不再試）；
  // 沒有合格的容器＝'notarget'（不計次，下一次擷取再試）
  function limTargetFor(t, el) {
    if (!limFrom || typeof t.track.restrictTo !== 'function' || typeof t.video.requestVideoFrameCallback !== 'function') {
      t.limNo = true;
      return 'unsupported';
    }
    // 建立與解除都只能靠新的一格的通知確認：這條串流的 <video> 還沒通知過任何一格（有這個函式卻不通知）就不試——
    // 試了會等不到影格而退回，解除也確認不了而停掉分享。不計次、不設不再試：之後的擷取再看一次
    if (!t.vfcSeen) return 'novfc';
    return (el && tabTargetOf(t, el)) || 'notarget';
  }

  // 限制的容器：els＝這張加上現在整張看得到的 tab 紀錄（翻過去停在畫面外的舊頁不算）。組合樹上（穿過 shadow host）所有人共同的祖先、
  // 不含 body／html，留下：方框整個在視窗內、每張的方框都在它的方框內（各邊容許 TAB_FULL_TOL）、看得到而且不是 contents／inline／
  // preserve-3d、不是被 ban 的容器（outside 退回的）或它的內層、圖片宿主與懸浮球都不在它裡面——在留下的裡面一律挑最外層的
  //（每頁的外包層、整條軌道會隨翻頁移動；比它們外層、整個在視窗內的容器方框固定）。選錯由 limCheck／建立時的影格檢查接住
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
      pick = n;   // 由近到遠：最後一個合格的就是最外層
    }
    return pick;
  }

  // 容器自己已經是堆疊環境（Element Capture 的要求）：是就不寫 isolation
  function limStackCtx(n) {
    const s = computed(n) || {};
    const set = (k) => !!s[k] && s[k] !== 'none';
    const pos = String(s.position || 'static');
    if (s.isolation === 'isolate' || pos === 'fixed' || pos === 'sticky' || (pos !== 'static' && String(s.zIndex || 'auto') !== 'auto')) return true;
    if (['transform', 'filter', 'backdropFilter', 'perspective', 'clipPath', 'maskImage'].some(set)) return true;
    if ((s.opacity !== undefined && s.opacity !== '' && Number(s.opacity) < 1) || (!!s.mixBlendMode && s.mixBlendMode !== 'normal')) return true;
    return /(?:^|[\s,])(?:transform|opacity|filter)(?:$|[\s,])/.test(String(s.willChange || '')) || /paint|layout|strict|content/.test(String(s.contain || ''));
  }

  // 在容器上寫 isolation: isolate !important（先記下原值與優先順序；已經是我們寫的就不重記）。寫完讀計算樣式，不是 isolate 回 false
  function limIsoOn(L) {
    const s = L.target.style;
    const ours = !!L.iso && s.getPropertyValue('isolation') === 'isolate' && s.getPropertyPriority('isolation') === 'important';
    if (!ours) L.iso = { old: s.getPropertyValue('isolation'), pri: s.getPropertyPriority('isolation') };
    s.setProperty('isolation', 'isolate', 'important');
    return (computed(L.target) || {}).isolation === 'isolate';
  }

  // 還原 isolation：只在目前的值仍是我們寫的時候寫回原值與原優先順序（網站改過的保留）；沒寫過什麼都不做。不包 g()：模組停用後也要還原
  function limIsoOff(L) {
    if (!L || !L.iso) return;
    const w = L.iso;
    L.iso = null;
    try {
      const s = L.target.style;
      if (s.getPropertyValue('isolation') !== 'isolate' || s.getPropertyPriority('isolation') !== 'important') return;
      if (w.old) s.setProperty('isolation', w.old, w.pri); else s.removeProperty('isolation');
    } catch (_) { /* 還原不了不影響 */ }
  }

  // 容器看得到的那塊（方框 ∩ 視窗）；空的回 null
  function limView(L) {
    const r = L.target.getBoundingClientRect();
    const V = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, finiteOr(win.innerWidth, 0)), bottom: Math.min(r.bottom, finiteOr(win.innerHeight, 0)) };
    return V.right > V.left && V.bottom > V.top ? V : null;
  }

  // 元素在容器的子樹裡（組合樹）、方框在容器看得到的那塊裡（容許 TAB_FULL_TOL）
  function limInside(L, el, box, V) {
    const T = TAB_FULL_TOL;
    return !!el && !!box && !!V && followUp(el).includes(L.target)
      && box.left >= V.left - T && box.top >= V.top - T && box.right <= V.right + T && box.bottom <= V.bottom + T;
  }

  // ping 元素：宿主裡 1×1、fixed、視窗左緣垂直置中（四角是校準標記的位置）、層級高於宿主裡自己的所有東西（被不透明的疊層蓋住就拍不出格）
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

  // 製造一次重畫（唯一的入口；在動畫幀裡呼叫、帶那一格的時間戳）。回這次可以當「開始等」的 ping 時刻，沒有回 null：
  // 同一格已經 ping 過 → 回同一個時刻（不切換：同一格切兩次回到原值不出格）；上一次還沒回應而未滿 TAB_PING_MS → null；否則換下一色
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

  // 一個等影格的人（w.since＝自己開始等之後的第一個 ping）這一格要做的：還沒有 since 就去 ping；有了而最近一次 ping 已超過
  // TAB_PING_MS（沒回應、或回應的那一格不合用）就再 ping。since 不跟著重發往後推（新鮮度對 since 比）
  function limNudge(t, w, now) {
    if (w.since === null) {
      w.since = limPing(t, now);
      w.n0 = t.vf ? t.vf.n : 0;
      return;
    }
    if (t.ping && now - t.ping.rafAt >= TAB_PING_MS) limPing(t, now);
  }

  // 一直聽新的一格（requestVideoFrameCallback）：記下最近一格 { cap（captureTime）, w, h, n }；晚於最近一次 ping 的一格＝那次 ping 有回應了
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

  // 影格 vf 這一格可以用：是這次等待開始之後拍的（captureTime 晚於 since）、<video> 上的就是它。
  // loose（只給解除用）：影格不帶 captureTime（建立時就因 nocapt 失敗、要解除的那條串流）→ 改看 since 之後又來了新的一格；
  // 解除還另外要求四角標記都讀得到，限制中的影格讀不到標記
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

  // 建立限制（tabGrab 的限制段：四個標記剛對上，宿主藏著、標記還在；x＝{ read, live, el, colors, marks, sc（對上那一格的整頁倍率）}）。
  // 必要時寫 isolation → fromElement → restrictTo(rt)（都有上限）→ 放 ping、聽影格，等一格「這次等待開始之後拍的、不是整頁（四角讀不到
  // 任何一個標記）、大小和容器看得到的那塊同比例」的影格，在那一格同步 read() 並裁切，建立 t.lim。結果寫在 est.out：
  // 成功 { frame, at } 或 { issue }（限制成立、這張這次不成）；失敗 { why }（已解除限制，照舊路）；{ why, stop }（解除不成、串流已停）
  async function limOpen(t, est, target, x) {
    // roundAt＝最近一輪完成的時刻（建立時＝建立完成）；idle＝那之後累計的靜止時間；stuckAt＝退回 moving 的計時起點（一輪完成、停頓格、
    // 暫停中重新起算；連續的停頓格只算第一格）；stalled＝上一格是停頓格；lapse＝有效判定已逾期、譯圖已照「沒有判定」藏過（下一輪完成
    // 才清掉）；sum＝上一輪逐張判定的摘要（診斷）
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
      if (t.ping) t.ping.wait = false;   // 軌道狀態變了：之前的 ping 等的是舊狀態的影格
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
              // 合格：限制成立。這一格同步裁（read 不成＝這張這次不成，限制照樣留著）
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

  // 建立失敗：還原 isolation、計次；呼叫過 restrictTo(rt) 就解除（沿用擷取中的標記），解除不成回 stop（串流已由 limOff 停掉）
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

  // tabGrab 收尾時（成功、失敗、中斷）：還沒交出去的限制後裁切放掉；限制段還沒有結論（中斷：還原、track 結束、全螢幕、候選作廢、模組出錯）
  // → 還原 isolation，呼叫過 restrictTo(rt) 而串流還是這一條、還活著 → 解除（t.unlim）。不包 g()：模組停用後也要還原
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

  // tab-grab 診斷的限制欄位：lim（ok／理由）、k、limMs、tag（容器的標籤名）、limFails
  function limNote(t, est, note) {
    if (est) return est.why ? { lim: est.why, limFails: t.limFails } : { lim: 'ok', k: est.k, limMs: est.ms, tag: est.tag, limFails: t.limFails };
    return note ? { lim: note, limFails: t.limFails } : {};
  }

  // 解除限制：restrictTo(null) → 宿主提到最高、懸浮球藏起來、四角放標記（reuse＝擷取中已經在的那一組，還連著就沿用）→ ping、沒回應就重發，
  // 等一格「這次等待開始之後拍的、比例和當下視窗相同、四角標記都讀得到」的整頁影格 → 拿掉 ping、停聽影格。每一步先確認串流還是這一條
  //（不是就安靜結束、不停串流：ping 由停串流時的 limEnd 收）。被拒、逾時、TAB_FRAME_MS 內等不到 → 軌道狀態不明 → tabStop('limit')。
  // 標記、宿主層級、懸浮球在 finally 只還原自己改的。同一條串流同時只有一個（t.unlim），完成後清掉。回 true｜false（停掉了）｜'gone'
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
        if (!own.length && !reuseOk()) {   // 沿用的標記被擷取收尾拿掉了：自己放一組、從頭等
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
      for (const f of undo.reverse()) { try { f(); } catch (_) { /* 繼續恢復其他項 */ } }
      if (dot) release(dot.c);
    }
  }

  // 生效中退回（取樣端或擷取端）：之後一律走舊路；還原 isolation；只有 outside 會 ban 容器；計次；解除（t.unlim）。
  // 已貼的譯圖：翻好的 tab 紀錄一律藏起來、已經藏著的也從這一刻重新算（等於使用者剛動過，舊路從這一刻起照 3 秒＋補看確認底下有沒有換）；
  // 送出還沒回來的：有還沒驗過的被略過動作（limUnchecked）→ 照舊路「使用者動了」收掉，其他的裝上前由 tabRecheck 再驗；
  // 還沒送出的擷取會先等解除再走舊路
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

  // 使用者動作因為有效判定被略過（kept）之後，還沒有一輪比過沒換：最近判沒換的那一輪（或限制路擷取）的 ping（limOkSince）在動作之前
  //——那一輪用的影格只保證晚於 ping，可能早於動作，不算驗過這個動作
  function limUnchecked(ent) {
    return ent.kind === 'tab' && ent.keptAt > ent.limOkSince;
  }

  // 跟讀結束（不是再按 Alt+P）：解除限制，不 ban、不計次。回這次有沒有解除
  function limRelease(t) {
    if (!t || !t.lim) return false;
    const L = t.lim;
    t.lim = null;
    limIsoOff(L);
    diag('img-page', { action: 'tab-lim-drop', why: 'follow', limFails: t.limFails });
    limOff(t);
    return true;
  }

  // 串流要停了（tabStop、模組出錯）或再按 Alt+P：不呼叫 restrictTo(null)，只還原 isolation、拿掉 ping、停聽影格。可以重複呼叫。不包 g()
  function limEnd(t) {
    if (!t) return;
    limIsoOff(t.lim);
    limIsoOff(t.limPend);
    t.lim = null;
    t.limPend = null;
    limPingOff(t);
  }

  // 生效中每格動畫幀（tick）：量幾何（視窗、容器看得到的那塊、每張 tab 紀錄的方框；任一邊差 1 px 以上＝在動）。
  // 在動：不開新的一輪、進行中的作廢、看門狗不計時。
  // 每 PAGE_SIG_MS 跑一次 limCheck（只看結構與方框，在動時也跑）；退回理由 → 退回；'pause' 或在動 → 不開新的一輪，改跑一次不取鍵的跟讀取樣。
  // 靜止、距上一輪完成 ≥ PAGE_SIG_MS → 開一輪：自己 ping、等一格這一輪開始之後拍的、大小和容器看得到的那塊同比例、<video> 上就是它的影格
  //（取樣時刻）→ 在那一格先逐張比過已送出的 tab 紀錄（limJudgeAll），再跑取鍵的跟讀取樣（tabPeek 只在這時回鍵）。
  // 看門狗：這一輪累計的靜止時間超過 TAB_FRAME_MS 還沒有取樣時刻 → silent。
  // 出口：最近一輪完成後超過 TAB_MOVE_MAX 沒有再完成一輪（容器不在畫面裡的暫停、停頓格重新起算；例如一直在動、或動動停停每段靜止都短到
  // 一輪做不完）→ 退回 moving。
  // 譯圖：最近一輪完成後超過 FOLLOW_HOLD_MS（牆上時間，在動也算）、或那之後累計的靜止時間超過 PAGE_SIG_MS＋TAB_FRAME_MS、或停頓格
  //（有效判定逾期）→ 翻好的照「沒有判定」藏起來一次（limHoldAll），之後一輪內補判、沒換就顯示回來。
  // 停頓格（和上一格隔超過 TAB_STALL_MS）：進行中的一輪作廢重開（停頓前 ping 的影格不用），看門狗與出口從這一格重新起算
  //（連續的停頓格只算第一格）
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
    // 頁面這段時間沒在畫（分頁切到背景、最小化、鎖定螢幕）：這一格不算進看門狗與出口，從這一格重新起算；進行中的一輪作廢
    //（since 重新取：停頓前 ping、之後才送到的影格不拿來判）；有效判定當場逾期，直到下一輪完成
    const stall = gap > TAB_STALL_MS;
    const dt = stall ? 0 : gap;
    if (stall) {
      L.round = null;
      // 出口只在一段連續停頓格的第一格重新起算：看得見的頁面一直每格都停頓（每秒不到 2 格）時一輪都做不完，照樣在 TAB_MOVE_MAX 後退回
      if (!L.stalled) L.stuckAt = now;
      limLapse(L, now, 'stall');
    }
    L.stalled = stall;
    if (L.paused) L.stuckAt = now;   // 容器不在畫面裡的暫停不算進出口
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
      // keys：這一格逐張判定裁過的鍵（tabPeek 直接用）；verdict：每張的判定（followOne 看）
      const s = { k, V, since: R.since, outside: false, keys: new Map(), verdict: new Map() };
      L.sampling = s;
      try {
        limJudgeAll(t, L, s, now);
        followTick(true);
      } finally { L.sampling = null; }
      if (t.lim !== L) return undefined;
      // 跟讀這一輪要看的頁（屬於閱讀區、整張看得到）不在容器裡：限制後的影格永遠看不到它，退回舊路（安全方向；limCheck 只看閱讀區裡的）
      if (s.outside) return limDrop(t, 'outside');
      Object.assign(L, { roundAt: now, stuckAt: now, round: null, idle: 0, lapse: false });
      L.n++;
      return undefined;
    }
    if (R.still > TAB_FRAME_MS) return limDrop(t, 'silent');
    return undefined;
  }

  // 取樣時刻逐張判定（包 2）：每一張已送出的 tab 紀錄（等結果中或翻好的）都在這一格比過底下。
  // 沒換 → 記下有效判定的時刻（limOkAt）與這一輪的 ping（limOkSince，見 limUnchecked），藏著的當場顯示回來；換了 → limChanged（下一格的 check 收掉，同讀得到的 canvas）；
  // 沒有判定 → 翻好而且顯示著的藏起來（已經藏著的不再藏、不刪跟讀記下的鍵）——顯示著的譯圖每一輪都驗過。等結果中的沒有判定不動（裝上前再驗）。
  // 判定的摘要（每種幾張、幾張是只露出一部分比的）有變才記一行診斷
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

  // 一張的判定：{ v: 'same'｜'changed'｜''（沒有判定）, part（只露出一部分比的）}。
  // 元素不在容器的子樹裡 → 沒有判定。整張看得到（同 tabPeek）→ 照這一格的倍率與原點整張裁、算簽章和擷取時的比：一片同色或 pageSigChanged → 換了。
  // 基準是整頁路拍的（跨路）：換了照換了；沒換要緊鄰兩輪（lim.n）都這樣才換基準（改成這一路的鍵、這一格的裁切留成基準圖），換之前不算數。
  // 只露出一部分（看得到的部分佔內容區 ≥ TAB_PART_MIN）而且有這一路的基準圖 → 影格看得到的那一截先裁到自己的 canvas（同整張的 tabCut）、
  // 基準圖照內容區裡的比例裁同一截，各自縮成 32×32 比：一邊一片同色另一邊不是 → 換了；兩邊都一片同色 → 沒有判定。其他 → 沒有判定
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
    // 影格實際裁到的那一截（整數影片像素）換回 CSS 方框，基準圖照它在內容區裡的比例裁同一截
    const Q = { left: V.left + r.x / s.k.sx, top: V.top + r.y / s.k.sy, right: V.left + (r.x + r.w) / s.k.sx, bottom: V.top + (r.y + r.h) / s.k.sy };
    const rp = [(Q.left - bx.left) / bw * ref.width, (Q.top - bx.top) / bh * ref.height, (Q.right - Q.left) / bw * ref.width, (Q.bottom - Q.top) / bh * ref.height];
    let f = null;
    let a = null;
    let c = null;
    try {
      // 和整張看得到、擷取（基準圖）同一條取樣管線：影格先裁到自己的 canvas（tabCut，縮回 k0）再縮成簽章——
      // 直接把 <video> 縮成 32×32 實測不穩定（同一格沒換的頁被判成換了）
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

  // 這張有有效判定：限制生效中、最近完成的那一輪判定沒換（或在那之後用限制路擷取），而且沒逾期——那一輪完成到現在沒超過
  // FOLLOW_HOLD_MS（牆上時間，在動也算）、那之後累計的靜止時間沒超過 PAGE_SIG_MS＋TAB_FRAME_MS、沒有停頓格（現在離上一格動畫幀
  // 超過 TAB_STALL_MS 也算：停頓回來第一格之前的動作）。有的話使用者的按鍵、點擊、滾輪不藏也不收
  function limValid(ent) {
    const L = tab && tab.lim;
    if (!L || ent.kind !== 'tab') return false;
    const now = performance.now();
    return ent.limOkAt >= L.roundAt && !L.lapse && L.idle <= PAGE_SIG_MS + TAB_FRAME_MS && now - L.roundAt <= FOLLOW_HOLD_MS
      && !(L.prevAt !== null && now - L.prevAt > TAB_STALL_MS);
  }

  // 有效判定逾期（why：'lapse'｜'stall'）：照「沒有判定」把翻好、顯示著的藏起來一次；已經逾期的不重複，下一輪完成才清掉
  function limLapse(L, now, why) {
    if (L.lapse) return;
    L.lapse = true;
    limHoldAll(now, why);
  }

  // 翻好、顯示著的 tab 紀錄照「沒有判定」藏起來（有效判定逾期）；已經藏著的不再藏
  function limHoldAll(now, why) {
    let n = 0;
    for (const ent of [...ents.values()]) {
      if (ent.kind !== 'tab' || ent.phase !== 'done' || ent.held) continue;
      followHold(ent, now);
      n++;
    }
    if (n) diag('img-page', { action: 'tab-lim-hold', why, n });
  }

  // 基準圖（限制路擷取時送出去的那張；只露出一部分時比同一截用）：只留最近 TAB_REF_KEEP 張紀錄的，多的放掉最舊的；收掉、重翻、
  // 基準換成整頁路的時候放掉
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

  // 生效中的狀態檢查（不需要影格）：回 ''（可以開新的一輪）｜'pause'｜退回理由。
  // track 結束交給 tabStop；容器斷開或藏起來 → gone；圖片宿主或懸浮球進了容器 → host；堆疊環境不成立 → 補寫 isolation、這一段暫停，
  // 一段限制裡超過 TAB_ISO_READD 次 → iso；看得到夠多（≥ TAB_PART_MIN）的 tab 紀錄或閱讀區裡讀不到的候選不在容器裡、或看得到的部分
  // 不在容器看得到的那塊裡 → outside（排在 V 空的暫停之前：容器整個移出畫面、新頁出現在別的容器時不會靜靜停住）；V 是空的 → 'pause'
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

  // 生效中的擷取與裝上前再驗（不藏、不放標記、不設 grabEnd）：自己 ping、等一格「這次開始等之後拍的、從那之後元素方框與容器都沒再動、
  // 大小和容器看得到的那塊同比例、<video> 上就是它」的影格，在那一格同步 read() 並照那一格的倍率與原點裁（輸出縮回 limK0）。
  // read 的元素不在容器裡或不在影格裡 → 退回 outside；靜止累計超過 TAB_FRAME_MS → 退回 silent；限制被別處收掉 → 不再退回。
  // 這三種都等解除（t.unlim）之後，在同一個佇列工作裡改走舊路（這次不再試建立）。一直在動、總共等超過 FOLLOW_HOLD_MS → imgTabPartly（不退回）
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
      if (gap > TAB_STALL_MS) { still = 0; total = 0; }   // 頁面這段時間沒在畫：從這一格重新起算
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
      // 容器整個不在畫面裡（V 空）：限制後的軌道不出格，等不到；不算失敗——當場照 read 判（再驗：動過＝changed；擷取：不是整張看得到
      // ＝imgTabPartly）。read 說可以裁＝元素看得到卻不在容器看得到的那塊裡＝選錯容器（outside）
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

  // Alt+P：只認使用者親手按的、不是按住連發、焦點不在輸入框／寫作面板；有候選（或有要還原的）才攔下，沒有就放行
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

  // 晚註冊：游標第一次經過新來源的候選（尺寸與看得到的面積同 Alt+P 的條件）→ 選單與面板列出現
  function maybeArm(el) {
    const kind = pageKindOf(el);
    if (!kind || kind === 'img') return;
    const vw = finiteOr(win.innerWidth, 0);
    const vh = finiteOr(win.innerHeight, 0);
    if (pageVisibleArea(el.getBoundingClientRect(), vw, vh) >= PAGE_MIN_VIEW * vw * vh) arm(kind);
  }

  // 面板打開時（游標經過不到候選的網站：canvas 是 pointer-events:none）：挑一次元素，有新來源的候選就晚註冊。只挑、不讀像素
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
    // 晚註冊的選單：註冊出錯只記一行，不停用圖片翻譯
    for (const cb of armCbs.splice(0)) { try { cb(); } catch (e) { diag('img-page', { action: 'menu-error', message: errMsg(e) }); } }
  }

  // ---- 啟動（閒置）：只讀快照、聽事件 ----
  diag('img-init', { enabled: view.enabled, known: view.known, minSize: view.minSize });
  listen(win, 'pointermove', onMove, { capture: true, passive: true });
  listen(win, 'popstate', navCheck);
  listen(doc, 'fullscreenchange', () => { if (doc.fullscreenElement) { clearAll('fullscreen'); tabStop('fullscreen'); followEnd('off'); } });
  listen(win, 'keydown', onPageKey, true);

  return {
    isDead: () => dead,
    setSitePlayerOpen: g(setSitePlayerOpen, 'img-site-player'),
    // 翻譯畫面這一頁（選單與懸浮球面板用；面板開啟時才來拿）
    pageAvailable: () => { g(pageProbe, 'img-page')(); return armed && !dead && view.enabled !== false && !siteDisabled(location.hostname, view.disabledSites); },
    pageOn: () => !dead && (!!follow || pageActive(finiteOr(win.innerWidth, 0), finiteOr(win.innerHeight, 0)).length > 0),
    togglePage: g(togglePage, 'img-page'),
    // 跟讀開始、結束的提示（startBrowser 接到懸浮球的 web.tip）
    setTip: (fn) => { tipFn = typeof fn === 'function' ? fn : null; },
    // 選單項目什麼時候註冊：游標第一次經過新來源的候選（或 Alt+P 找到）時
    whenReady: (cb) => { if (armed) cb(); else armCbs.push(cb); },
  };
}

// ===========================================================================
// 寫作輔助面板（快速鍵叫出；plans/imt-lite-m6-write.md 第 2 批、Claude 修訂與審查後修訂）
// ===========================================================================
// 閒置只聽按鍵（window 捕獲階段一層攔截，修訂 8、20）；叫出當下抄上下文（修訂 4、5）；拿到最新設定前不送（修訂 15）；
// 回應先對編號（修訂 18）。插入一律經輸入框翻譯的 replaceValue 再驗（修訂 6、7、16）。草稿與結果不印、不存。

const WRT_TOAST_MS = 4000;                 // 面板關閉後的提示（設定剛改成停用）
const WRT_HOST_READD_MAX = 3;              // 宿主被網頁移除時最多補回幾次
const WRT_LANG_KEYS = Object.freeze({ auto: 'wrtLangAuto', 'zh-TW': 'wrtLangZhTW', 'zh-CN': 'wrtLangZhCN', en: 'wrtLangEn', ja: 'wrtLangJa', ko: 'wrtLangKo' });
const WRT_TONE_KEYS = Object.freeze({ neutral: 'wrtToneNeutral', formal: 'wrtToneFormal', casual: 'wrtToneCasual' });
const WRT_ACTION_KEYS = Object.freeze({ polish: 'wrtActPolish', compose: 'wrtActCompose', translate: 'wrtActTranslate' });
// 面板裡穿出 shadow root、帶使用者文字的事件（InputEvent.data、剪貼簿）：和按鍵同一層攔下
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
  // 寫作輔助選了 Google 翻譯：潤飾、照要點寫與語氣停用（變淡、不能點）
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

// field：startInput 回傳的欄位小工具 { eligible, deepActive, replaceValue }；沒有（輸入框翻譯沒啟動成功）＝不能插入
function startWrite(diag, loaderHost, field) {
  // ---- document-start 先留住會用到的內建函式（網頁的程式之後才執行，改不到這些參照）----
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
  } catch (_) { /* 沒有剪貼簿 API：複製時退回 execCommand */ }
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
  // 用 document-start 時留住的 stopImmediatePropagation（網頁之後換掉原型上的也擋得住）
  let nativeStop = null;
  try {
    const f = typeof Event === 'function' && Event.prototype ? Event.prototype.stopImmediatePropagation : null;
    nativeStop = typeof f === 'function' ? f : null;
  } catch (_) { nativeStop = null; }
  const stopNow = (e) => {
    if (nativeStop) nativeStop.call(e);
    else if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
  };

  // ---- 狀態 ----
  let cacheView = writeCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 提示語言用；按鍵當下會重讀
  let dead = false;
  let sitePlayerOpen = false;
  let composing = false;             // compositionstart～compositionend
  let open = false;
  let openSeq = 0;                   // 每次叫出、關閉都加一：設定回應對不上就丟
  let genSeq = 0;                    // 每次產生、取消、關閉都加一：產生的回應對不上就丟
  let pressed = '';                  // 叫出面板的那組快速鍵（再按一次＝關閉）
  let openHref = '';
  let target = null;                 // 叫出當下焦點所在的合格輸入框 { el, value, href }；沒有＝沒有「插入」
  let latest = null;                 // 這次叫出讀到的最新設定（writeSettingsView）；還沒回來是 null
  let settingsState = 'idle';        // idle｜pending｜ok｜failed
  let settingsReq = null;
  let genReq = null;
  let waitingSend = false;           // 按了「產生」、在等設定回來
  let generating = false;
  let action = 'polish';
  // 這次叫出用的 models.write（叫出時是快照的，最新設定回來後換成最新的）：'google' 時只能用「翻譯」
  //（plans/yakuru-google-all-tasks.md、D4：潤飾與照要點寫停用、翻譯鈕改名、語氣變灰、參考內容不送）
  let panelModel = '';
  let langTouched = false;           // 使用者這次改過輸出語言／語氣：最新設定回來時不蓋掉
  let toneTouched = false;
  let pendingOpen = null;            // 快照不知道時：先讀設定、允許才開面板（{ req }）
  let toastTimer = null;
  const listeners = [];
  // 宿主（第一次叫出時才建）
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

  function uiLang() { return pickUiLang((latest && latest.uiLang) || cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }
  const googleMode = () => panelModel === 'google';
  const hintKey = () => (googleMode() ? 'wrtGoogleOnlyTranslate' : 'wrtHint');
  // 換這次面板的引擎：Google 時動作固定「翻譯」；狀態列還是操作提示時換成對應的那一句
  function applyModel(m) {
    panelModel = typeof m === 'string' ? m : '';
    if (googleMode()) action = 'translate';
    if (statusKey === 'wrtHint' || statusKey === 'wrtGoogleOnlyTranslate') statusKey = hintKey();
  }

  // 例外一律收在這裡：記一行、拿掉自己的東西、寫作面板停到重新整理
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
      try { tgt.removeEventListener(type, fn, opts); } catch (_) { /* 忽略 */ }
    }
    try { if (host) host.remove(); } catch (_) { /* 忽略 */ }
    host = null;
  }

  function listen(tgt, type, fn, opts) {
    const h = g(fn, `wrt-${type}`);
    tgt.addEventListener(type, h, opts);
    listeners.push([tgt, type, h, opts]);
  }

  function abortReq(h) {
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { /* 忽略 */ }
  }

  function prevent(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
  }

  // ---- 請求（同輸入框翻譯）----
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

  // ---- 叫出當下的上下文（修訂 4、5）----
  // 焦點沿著 open shadow root 一路往裡取
  function activeDeep() {
    let a = doc.activeElement || null;
    for (let depth = 0; a && depth < 32; depth++) {
      const r = a.shadowRoot;
      if (!r || !r.activeElement) break;
      a = r.activeElement;
    }
    return a;
  }

  // 焦點在任何輸入框裡（input、textarea、select、可編輯區塊；不論合不合格）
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
    // 焦點在輸入框時不讀選取：Chromium 會把輸入框裡選的字也回出來（可能是敏感欄位）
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

  // ---- 宿主與面板：一個 closed shadow root（只是樣式封裝，網頁仍能移除宿主）；文字一律 textContent ----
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
    // 參考內容（可編輯、可清除、字數）
    const refSec = mk('div', 'sec', panel);
    const refLbl = mk('div', 'lbl', refSec);
    refLblEl = mk('span', '', refLbl);
    const refEnd = mk('span', 'lbl-end', refLbl);
    refCountEl = mk('span', 'count', refEnd);
    refClearBtn = mkBtn('link', refEnd, onRefClear);
    refEl = mk('textarea', 'ref', refSec);
    refEl.setAttribute('rows', '3');
    refEl.setAttribute('spellcheck', 'false');
    // 草稿／要點（字數／4000）
    const draftSec = mk('div', 'sec', panel);
    const draftLbl = mk('div', 'lbl', draftSec);
    draftLblEl = mk('span', '', draftLbl);
    draftCountEl = mk('span', 'count', draftLbl);
    draftEl = mk('textarea', 'draft', draftSec);
    draftEl.setAttribute('rows', '4');
    // 三個動作
    const actSec = mk('div', 'sec', panel);
    actLblEl = mk('div', 'lbl', actSec);
    const actRow = mk('div', 'row', actSec);
    actRow.setAttribute('role', 'group');
    for (const a of WRITE_ACTIONS) {
      const b = mkBtn('act', actRow, (e) => onActionClick(e, a));
      b.setAttribute('aria-pressed', 'false');
      actBtns[a] = b;
    }
    // 輸出語言、語氣、產生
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
    // 結果（可手改）
    resSec = mk('div', 'sec', panel);
    resSec.hidden = true;
    resLblEl = mk('div', 'lbl', resSec);
    resEl = mk('textarea', 'res', resSec);
    resEl.setAttribute('rows', '6');
    // 狀態列
    statusEl = mk('div', 'status', panel);
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    // 複製、插入（有目標才出現）、重新產生、關閉
    const btnRow = mk('div', 'row end', panel);
    copyBtn = mkBtn('', btnRow, onCopyClick);
    insertBtn = mkBtn('', btnRow, onInsertClick);
    regenBtn = mkBtn('', btnRow, onRegenerateClick);
    closeBtn = mkBtn('', btnRow, onCloseClick);
    toastEl = mk('div', 'toast', root);
    toastEl.setAttribute('role', 'status');
    host = h;
    panelEl = panel;
    doc.documentElement.appendChild(h);
    diag('wrt-host', { action: 'mount' });
    return true;
  }

  // 介面文字（叫出時、最新設定回來時依介面語言重畫）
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
  }

  function showToast(key) {
    if (!ensureHost()) return;
    clearToastTimer();
    toastEl.textContent = t(key, uiLang());
    toastEl.style.setProperty('font-family', fontFamilyFor(langTagFor(uiLang())));
    toastEl.className = 'toast show';
    toastTimer = setTimeout(g(() => {
      toastTimer = null;
      if (toastEl) toastEl.className = 'toast';
    }, 'wrt-toast'), WRT_TOAST_MS);
  }

  // ---- 開／關面板 ----
  // fresh＝v 是剛從伺服器讀到的（快照不知道的那條路），不必再讀
  function openPanel(ctx, shortcut, v, fresh) {
    if (!ensureHost()) return;
    hideToast();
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
    try { draftEl.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
    diag('wrt-open', {
      fresh: !!fresh, target: !!target, insert: !!tools, draftChars: target ? target.value.length : 0,
      refChars: ctx.ref.length, refTrimmed: ctx.refTrimmed,
    });
    callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：使用者有動作了，順便查新版（外層自己節流）
    if (!fresh) requestSettings(my);
  }

  // 關閉並中止進行中的請求；欄位清空（不留內容）。restore＝焦點原本在面板裡時還給原輸入框（還在的話）
  function closePanel(why, restore) {
    if (!open) return;
    const hadFocus = !!host && doc.activeElement === host;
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
    const tg = target;
    target = null;
    if (panelEl) {
      panelEl.className = 'panel';
      setArea(refEl, '');
      setArea(draftEl, '');
      setArea(resEl, '');
      resSec.hidden = true;
    }
    setStatus('', false);
    const refocus = !!(restore && hadFocus && tg && tg.el.isConnected !== false);
    diag('wrt-close', { why, refocus });
    if (refocus) {
      try { tg.el.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
    }
  }

  // 網址變了（單頁網站換頁）→ 關閉。回 true＝已關
  function navCheck() {
    if (open && location.href !== openHref) {
      closePanel('nav', false);
      return true;
    }
    return false;
  }

  // ---- 設定（修訂 15）----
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
      // 回應裡的 settings 含通行碼：只抽需要的欄位（白名單），原始回應不留
      const settings = r.json.settings;
      const v = writeSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      const why = !v.known ? 'no-write' : writeSiteReason(location.hostname, v);
      diag('wrt-settings', { ok: true, status: r.status, pass: !why, reason: why || null });
      if (why) {   // 舊伺服器、剛關掉、這個網站剛被擋：關面板並提示
        closePanel('settings', true);
        showToast(v.known ? 'wrtTurnedOff' : 'serverOutdated');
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

  // 設定讀不到：提示原因、不送（再按一次「產生」會重讀）
  function settingsFailed(issue) {
    settingsState = 'failed';
    waitingSend = false;
    renderButtons();
    setStatus(issue, true);
  }

  // ---- 產生／取消 ----
  // 草稿與參考內容的檢查：不合格回提示鍵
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
    // 還沒拿到最新設定：等它回來再送（失敗過就重讀一次）
    waitingSend = true;
    renderButtons();
    setStatus('wrtChecking', false);
    diag('wrt-wait', { state: settingsState });
    if (settingsState !== 'pending') requestSettings(openSeq);
  }

  function send() {
    if (!open || navCheck()) return;   // 排隊等設定的期間網站可能用 pushState 換了頁（沒有 popstate）：舊頁的草稿不送
    waitingSend = false;
    const draft = getArea(draftEl);
    const ref = getArea(refEl);
    const bad = inputProblem(draft, ref);   // 等設定的期間可能又改過
    if (bad) {
      renderButtons();
      setStatus(bad, true);
      return;
    }
    const v = latest;
    const lang = WRITE_TARGET_LANGS.indexOf(langSel.value) !== -1 ? langSel.value : v.targetLang;
    const tone = WRITE_TONES.indexOf(toneSel.value) !== -1 ? toneSel.value : v.tone;
    const withRef = ref.trim() !== '' && !googleMode();   // Google：參考內容不適用，不送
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
      if (!open || om !== openSeq || my !== genSeq) return;   // 面板已關、已重開、已取消或已重新產生
      genReq = null;
      generating = false;
      const ms = Math.round(nowMs() - t0);
      const out = writeOutcome(r);
      if (navCheck()) return;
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
  }

  function toggleGenerate() {
    if (generating || waitingSend) cancelGenerate();
    else generate();
  }

  // ---- 複製：先試 navigator.clipboard，失敗退回選取結果欄＋execCommand('copy') ----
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
    const same = () => open && om === openSeq && gm === genSeq;   // 面板沒關、沒重開、沒重新產生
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
          if (same()) done(fallbackCopy(), 'execCommand');   // 編號不符：不聚焦、不選取、不複製
        }, 'wrt-copy'));
        return;
      }
    }
    done(fallbackCopy(), 'execCommand');
  }

  // ---- 插入（修訂 6、7、16）----
  function insertResult() {
    if (!open || !tools || !target || navCheck()) return;
    const tg = target;
    const str = getArea(resEl);
    if (!str.trim()) { setStatus('wrtResultEmpty', true); return; }
    // 網站把欄位換掉：唯一一個像同一欄位、值也相同的替身接手（resolveField）；找不到就擋成「欄位變了」
    if (tg.el.isConnected === false && typeof tools.resolveField === 'function') {
      const next = tools.resolveField(tg.el, tg.value);
      if (next) tg.el = next;
    }
    // 單行輸入框會把換行去掉（瀏覽器的規則）：不插入、面板與結果都留著，請使用者改成一行或改用複製
    if (tagOf(tg.el) === 'INPUT' && /[\r\n]/.test(str)) {
      diag('wrt-insert', { ok: false, reason: 'multiline', stage: 'check' });
      setStatus('wrtInsertMultiline', true);
      return;
    }
    // 元素還在、網址沒變、仍合格、值等於叫出時記下的值（不要求焦點還在它身上）
    if (!(tg.el.isConnected !== false && location.href === tg.href && tools.eligible(tg.el) === true && String(tg.el.value) === tg.value)) {
      diag('wrt-insert', { ok: false, reason: 'changed', stage: 'check' });
      setStatus('wrtInsertChanged', true);
      return;
    }
    try { tg.el.focus({ preventScroll: true }); } catch (_) { /* 焦點沒過去：下一步再驗時會擋下 */ }
    const r = tools.replaceValue(tg.el, str, tg.value);   // 聚焦之後那邊再驗一次才寫
    if (r && r.ok === true) {
      diag('wrt-insert', { ok: true, via: r.via || null });
      closePanel('insert', false);
      return;
    }
    const reason = r && r.reason === 'maxlength' ? 'maxlength' : 'changed';
    diag('wrt-insert', { ok: false, reason, stage: 'write' });
    setStatus(reason === 'maxlength' ? 'wrtInsertTooLong' : 'wrtInsertChanged', true);
    try { insertBtn.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
  }

  // ---- 面板上的操作（按鈕只聽 click、文字欄只聽 input；只認使用者親手的：isTrusted）----
  function trusted(e) { return !!e && e.isTrusted === true && open; }

  function onRefClear(e) {
    if (!trusted(e)) return;
    setArea(refEl, '');
    renderCounts();
    try { refEl.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
  }

  function onActionClick(e, a) {
    if (!trusted(e) || WRITE_ACTIONS.indexOf(a) === -1) return;
    if (googleMode() && a !== 'translate') return;   // 停用的按鈕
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

  // ---- 按鍵（唯一一層攔截；修訂 8、20）----
  function fromHost(e) {
    if (!host || !e) return false;
    if (e.target === host) return true;
    try {
      if (typeof e.composedPath === 'function') {
        const p = e.composedPath();
        return !!(p && p.length && p[0] === host);
      }
    } catch (_) { /* 退回 target */ }
    return false;
  }

  // 面板開著、事件目標是面板宿主：處理面板自己的三種鍵，然後一律不讓網頁（與後面的監聽）看到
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

  function onKeyDown(e) {
    if (!e) return;
    if (open && fromHost(e)) { onPanelKey(e); return; }
    if (open) navCheck();
    if (e.isTrusted !== true || e.repeat === true) return;
    if (e.isComposing === true || composing) return;
    for (const s of WRITE_SHORTCUTS) {
      if (matchWriteShortcut(e, s)) { onTrigger(e); return; }
    }
  }

  function onKeyOther(e) {   // keyup／keypress：面板裡的只攔、不做事
    if (e && open && fromHost(e)) onPanelKey(e);
  }

  // 帶文字的事件：面板開著、目標是宿主 → 在這裡算字數，然後不讓網頁看到（事件在 window 捕獲就停了）
  function onShield(e) {
    if (!e || !open || !fromHost(e)) return;
    if (e.type === 'input') renderCounts();
    stopNow(e);
  }

  // 按鍵已確定是某一組寫作快速鍵：先看快照決定攔不攔，再叫出（快照不知道時先問伺服器）
  function onTrigger(e) {
    if (sitePlayerOpen) { diag('wrt-skip', { reason: 'player' }); return; }
    if (doc.fullscreenElement) { diag('wrt-skip', { reason: 'fullscreen' }); return; }
    cacheView = writeCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 其他分頁可能剛改寫過：按鍵當下才讀
    const v = cacheView;
    if (!matchWriteShortcut(e, v.shortcut)) return;   // 不是設定的那一組（快照不知道時是預設的 Alt+W）
    if (v.known) {
      const why = writeSiteReason(location.hostname, v);
      if (why) { diag('wrt-skip', { reason: why }); return; }
    }
    const ctx = captureContext();   // 按鍵當下就抄下來（修訂 4）：之後焦點與選取都可能變
    if (open) closePanel('reopen', false);   // 面板開著、焦點在頁面上又按了一次：換成這一次的輸入框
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

  // 快照不知道：不攔這次按鍵，先讀設定，允許才開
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
      if (why) return;   // 舊伺服器、關閉、網站被擋、快速鍵不是這一組：靜靜結束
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
  for (const t of WRT_SHIELD_EVENTS) listen(win, t, onShield, true);   // 組字狀態的監聽先註冊：攔下之前已經記到
  listen(win, 'popstate', onNavEvent);
  listen(win, 'hashchange', onNavEvent);
  listen(doc, 'fullscreenchange', onFullscreen);

  return {
    isDead: () => dead,
    isOpen: () => open,
    setSitePlayerOpen: g(setSitePlayerOpen, 'wrt-site-player'),
  };
}

// ===========================================================================
// 網頁文字翻譯（懸浮球＋Alt+A；plans/imt-lite-m3-webpage.md 設計第 4–8、10 節）
// ===========================================================================
// 閒置只讀快照決定掛不掛球（不請求、不讀網頁文字）；觸發後才找段落、送出、插回，還原無殘留。
// 網頁和腳本在同一個環境（docs/knowledge/pitfalls/tampermonkey-sandbox-not-isolated.md）：只認 isTrusted、選項用無原型物件。

const WEB_STYLE_ID = 'yakuru-web-style';
const BALL_ID = 'yakuru-ball';
const BALL_SIZE_PX = 40;
const BALL_READD_MAX = 3;                  // 球被網頁移除時最多補回幾次（避免和網頁互搶）
const BALL_KEY_TOP = 'ball.topPercent';
const WEB_KEY_ACTIVE = 'web.activeSites';
const WEB_QUEUE_DEBOUNCE_MS = 80;          // 剛進待翻佇列的段落合併成批
// 頁面標題變了（站內換頁沿用同一個元素、網站的程式晚一點才設好標題）→ 仍留在頁面上的短段落改用新標題重送
// （plans/imt-lite-web-page-title-context.md 步驟 2.4）：
const WEB_TITLE_SETTLE_MS = 1500;          // 標題要穩定這麼久沒再變才算數（跑馬燈、倒數計時這種一直變的永遠等不到、不觸發）
const WEB_TITLE_RESEND_MAX_ROUNDS = 3;     // 每一頁（換頁歸零）最多因標題變動重送幾輪；到上限就停、保留目前的譯文
const WEB_MUTATION_DEBOUNCE_MS = 250;
const WEB_IO_MARGIN = '400px 0px 800px 0px';
const WEB_SAMPLE_PARAS = 10;               // 「總是自動翻譯」抽樣幾段
const WEB_MAX_INFLIGHT = 4;                // 同時在飛的批數上限（號碼牌）
const WEB_RETRY_MAX = 1;                   // 伺服器回報逾時（504／TIMEOUT）重試幾次
const WEB_REVEAL_MAX = 1500;               // 記住「因藏著而略過」的元素最多幾個（每次重新檢查都要量樣式）
// 會讓藏著的東西變看得到的屬性（展開選單、切換面板）
const WEB_REVEAL_ATTRS = ['class', 'style', 'open', 'hidden', 'aria-hidden', 'aria-expanded'];
// 變動觀察看的屬性：上面那些＋placeholder（網站自己改提示字）＋slot／name（宿主的子節點換了 slot、<slot> 改名：指派變了）；
// 主文件與每個 open shadow root 都用這一組
const WEB_WATCH_ATTRS = [...WEB_REVEAL_ATTRS, 'placeholder', 'slot', 'name'];
const WEB_ROOT_LISTEN_MIN = 200;           // 聽 slotchange 的 shadow root 超過這個數就清掉宿主已離開文件的
const WEB_LATE_HOST_MAX = 300;             // 記住「還沒有 shadow root 的自訂元素」最多幾個（之後才升級的要補掃）
// 沒有網址的同源內嵌框架（about:blank／srcdoc；plans/imt-lite-web-blank-frames.md）：框架文件當成主頁面的另一個根來掃
const WEB_BLANK_FRAME_MAX = 8;             // 同一頁最多收幾份框架文件（廣告程式大量開的空白框架不多花額度）
const WEB_FRAME_CAND_MAX = WEB_BLANK_FRAME_MAX * 2;   // 候選名單（同源、about: 網址，但還沒收：太小、藏著、還沒載入）最多記幾個
const WEB_FRAME_SWEEP_MAX = 64;            // 「顯示出來」訊號或視窗換大小時，重新看主文件的前幾個 <iframe>
const WEB_FRAME_SWEEP_GAP_MS = 1000;       // 上面那個重看最短隔多久一次
// 和網站拉鋸（框架一再把原文寫回、或把換過字的節點換成原文的新節點）：同一節點／同一段在這段時間內第 3 次就放棄
const WEB_FIGHT_MAX = 3;
const WEB_FIGHT_WINDOW_MS = 10000;
// 行內重排（plans/imt-lite-web-inline-reorder.md）：搬動會有副作用的元素——單位本身或裡面有這些就不用新格式
const WEB_INLINE_NO_MOVE = new Set(['IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'CANVAS', 'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON']);
const WEB_INLINE_BOX_DEPTH = 3;            // 行內重排往外殼裡最多走幾層（inlineEligible）
const WEB_INLINE_SCAN_MAX = 300;          // 一段的單位裡最多看幾個元素（超過就不用新格式）
// 行內單位裡又夾格式時（plans/yakuru-inline-nested-unit.md）：單位裡有這些就不合併——畫面上看得到、但不在收集到的文字節點裡
// （<br> 只是 tmpl 裡的空白、ruby 的讀音、圖片圖示），合併後譯文寫進一個節點，它們會留在原位、和譯文的相對位置就錯了
const WEB_NEST_VISUAL = new Set(['BR', 'RUBY', 'RT', 'RP', 'IMG', 'SVG', 'PICTURE', 'MATH']);

// 強制略過的子樹（挑段落與擷取文字共用同一套）
const WEB_SKIP_MEDIA = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'AUDIO', 'VIDEO']);
const WEB_NO_RENDER = new Set(['STYLE', 'SCRIPT', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT']);
const WEB_SKIP_CODE =new Set(['PRE', 'KBD', 'SAMP', 'VAR']);
// 其中出現在句子裡（行內）時當程式碼收進段落的：按鍵、範例輸出、變數（plans/imt-lite-web-inline-literal.md）
const WEB_INLINE_LITERAL = new Set(['KBD', 'SAMP', 'VAR']);
// 程式文件的方法簽名容器（plans/imt-lite-code-signature.md）：文件產生器標在簽名上的 class（完整 token 比對）
// Sphinx 4 以後的簽名是 <dt class="sig sig-object py"> 裡的 <span class="pre">、<em class="sig-param">，沒有 <code>
const WEB_SIG_CLASSES = new Set([
  // Sphinx（單獨的 sig 不認：論壇的個人簽名檔常用 class="sig"；Sphinx 的簽名一律同時帶 sig-object）
  'sig-object', 'sig-name', 'sig-prename', 'sig-param', 'sig-paren', 'sig-return', 'descname', 'descclassname',
  'member-signature', 'type-signature',   // javadoc（JDK 16 以後）
  'code-header',                          // rustdoc（docs.rs）
]);

// 這個元素是簽名容器：它和它裡面的字都當程式碼（不翻、不寫；整段只有簽名就不送，夾在句子裡是原樣單位）。
// tag＝大寫標籤名（目前不參與判斷，保留給之後的規則；不認 <tt>——只憑標籤會把用 <tt> 排版的一般文字擋掉）；
// cls＝class 屬性字串（不是字串的——例如 SVG 的 className 物件——當成空字串）。
// 不單獨認 <span class="pre">：Sphinx 的 span.pre 都在 dt.sig 或 <code> 裡，由容器帶進去，單獨認只是多一個誤傷面。
// 安全方向：寧可漏翻（留原文），不要把簽名翻掉（識別字被翻是錯誤資訊：pop →「流行音樂」）。但只限簽名容器，
// 不可擴大成所有 <dt>、所有等寬字。
// 已知不處理（往危險方向錯＝簽名照樣被翻，和改動前一樣）：沒有上列 class 的文件站（Sphinx 2 以前、cppreference、手寫的 API 頁）、
// 只靠等寬字型呈現的簽名、清單以外的文件產生器（Doxygen、TypeDoc…，真機看到再加）。
// 已知不處理（往安全方向錯＝該翻沒翻）：簽名容器裡夾的自然語言（Sphinx 簽名尾端的 [source] 連結字、javadoc 簽名裡的註解標記）；
// 非程式文件的網站剛好用了同名 class 包一般文字（那一塊連同裡面的子段落都不翻）。
function webSigCode(tag, cls) {
  if (typeof cls !== 'string' || cls === '') return false;
  const list = cls.split(/\s+/);
  for (let i = 0; i < list.length; i++) if (WEB_SIG_CLASSES.has(list[i])) return true;
  return false;
}
const WEB_SKIP_FORM = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
// 僅譯文模式不略過的表單元素：下拉選單走進去、每個選項一段（原地換字）；雙語模式照舊整個略過
const WEB_FORM_TEXT = new Set(['SELECT', 'OPTION']);
const WEB_FIELD_TAGS = new Set(['INPUT', 'TEXTAREA']);   // 有提示字（placeholder）的欄位
const WEB_BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DD', 'DT', 'FIGCAPTION', 'CAPTION',
  'TD', 'TH', 'SUMMARY', 'DIV', 'SECTION', 'ARTICLE']);
const WEB_LIST_TAGS = new Set(['UL', 'OL', 'DL', 'TABLE']);
// 不可插兄弟節點的容器：譯文附掛在內部尾端
const WEB_INSIDE_TAGS = new Set(['LI', 'TD', 'TH', 'SUMMARY', 'FIGCAPTION', 'CAPTION', 'DT', 'DD', 'BUTTON']);
// 譯文字色：文字底下可能畫著圖的元素（<picture> 看它裡面的 <img>），往上看幾層
const WEB_BACKDROP_MEDIA = new Set(['IMG', 'VIDEO']);
const WEB_BACKDROP_LEVELS = 6;
// 外掛式譯文（插在原文後面）沿用原文的計算後樣式：[getComputedStyle 的鍵, CSS 屬性]
const WEB_TR_COPY_STYLES = [['color', 'color'], ['fontSize', 'font-size'], ['fontWeight', 'font-weight'],
  ['lineHeight', 'line-height'], ['textAlign', 'text-align']];
// header／footer 只有不在這些元素裡面時才是整頁的頁首／頁尾（ARIA banner／contentinfo）
const WEB_SECTIONING = new Set(['ARTICLE', 'ASIDE', 'MAIN', 'NAV', 'SECTION']);

// 雙語模式的譯文元素（僅譯文模式原地換字，不插元素、不用樣式）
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
  // 小面板（位置由 ballPanelPos 算；放不下時內部捲動）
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

// 在框架裡啟動時（startBrowser 已核對過 loaderHost.frame＝{ sid, n, origin }，最上層給的工作階段，見「框架裡的字」一節）是框架模式，
// 只跟著最上層開始／還原：沒有懸浮球、快捷鍵、自動翻譯、連續翻譯清單，同時只送 1 批、字數預算另計
function startWebpage(diag, loaderHost, live) {
  let imageOf = null;   // 圖片模組的取用函式（bindImage；面板打開時才呼叫）
  // ---- document-start 先留住會用到的內建函式（網頁的程式之後才執行，改不到這些參照）----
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
  // 是不是主文件。沙箱裡拿到的 document 萬一和節點的 ownerDocument 不是同一個物件（包過一層），改用 <html> 元素認（元素的比對一向可靠）
  const isMain = (d) => d === doc || (!!d && !!doc.documentElement && d.documentElement === doc.documentElement);
  // 計算後樣式：元素在沒有網址的同源框架文件裡（見 frameDocOf）→ 用那份文件自己視窗的；拿不到再退回主視窗的
  const computed = (el) => {
    try {
      if (!el) return null;
      const d = el.ownerDocument;
      const v = d && !isMain(d) ? d.defaultView : null;
      if (v && typeof v.getComputedStyle === 'function') return v.getComputedStyle(el);
      return typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    } catch (_) { return null; }
  };
  // 偽元素（'::before'／'::after'）的 content；讀不到回空字串（呼叫端當成「不確定」）
  const pseudoContent = (el, which) => {
    try {
      const d = el.ownerDocument;
      const v = d && !isMain(d) ? d.defaultView : null;
      const cs = v && typeof v.getComputedStyle === 'function' ? v.getComputedStyle(el, which)
        : (typeof getComputedStyle === 'function' ? getComputedStyle(el, which) : null);
      return cs ? String(cs.content || '').trim() : '';
    } catch (_) { return ''; }
  };
  const frame = win.top !== win.self && loaderHost && isObj(loaderHost.frame) ? loaderHost.frame : null;   // null＝最上層
  // 最上層視窗：腳本沙箱裡的 window 可能是包過一層的，和 event.source／別的視窗的 .top 比對時兩種都認
  let realWin = null;
  let topWin = null;
  let realTop = null;
  try { realWin = typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow : null; } catch (_) { realWin = null; }
  try { topWin = win.top; } catch (_) { topWin = null; }
  try { realTop = realWin ? realWin.top : null; } catch (_) { realTop = null; }
  const cryptoObj = typeof crypto === 'object' && crypto ? crypto : null;
  // 這個網站要不要翻、掛不掛球；框架裡一律「翻、不掛球」（要不要翻只看最上層）
  const decide = (v) => {
    const d = webSiteDecision(location.hostname, v);
    return frame ? { ...d, active: true, showBall: false } : d;
  };

  // ---- 狀態 ----
  let cacheView = settingsCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 閒置時只看快照
  let liveView = null;               // 觸發後從伺服器讀到的設定（webSettingsView）；這一頁讀過就沿用
  let decision = decide(cacheView);
  let dead = false;
  let state = 'off';                 // off｜starting｜on
  let halted = null;                 // 停止原因（on 但不再送）
  let gen = 0;                       // 頁面版本：還原、換頁都加一；晚到的結果對不上就丟
  let startSeq = 0;
  let pageKey = '';
  let seq = 0;
  const paras = new Map();           // 段落元素 → 段落狀態
  const byId = new Map();            // 送出的 id → 段落狀態
  const ctlParas = new Set();        // 單獨成段的按鈕（外層區塊之後被收成一段時要丟掉，見 adopt）
  const memo = new Map();            // 本頁的「原文 → 譯文」對照（還原後保留，再點立即重現）
  let queue = [];                    // 待分批的段落
  let batchQueue = [];               // 已分好、等著送的批
  const inflight = new Set();
  let flushTimer = null;
  let mutTimer = null;
  const retryTimers = new Set();
  let io = null;
  let mo = null;
  const changedNodes = new Set();
  const addedRoots = new Set();
  const removedFrom = new Set();     // 有子節點被拿掉的元素：裡面有行內段落時要重新分段（區塊被拿掉 → 收回成一整段）
  const hiddenSeen = new Set();     // 因藏著而略過的元素（web-fixes2 修訂 1）：屬性變動、移過去、Tab 到時重新看是否已看得到
  // 僅譯文模式的原地換字（plans/imt-lite-web-redesign.md 核心 1、3、修訂 1）：
  // owned＝目前換過字的文字節點 → { orig（原本的 nodeValue）, written（我們寫的值）, P, hits, t0 }；強參照，
  // 還原、段落作廢時放回，節點離開文件時清掉。擷取段落文字一律經 srcOf：值還是我們寫的就讀原文（重掃、比對、反白都看原文）
  const owned = new Map();
  const selfWrites = new WeakMap();  // 腳本自己放回原文時寫的值：變動通知回來時認得，不當網站改字
  const foughtNodes = new WeakSet(); // 和網站拉鋸放棄的節點：之後重建的段落含它就不換字
  const foughtEls = new WeakSet();   // 同上（框架一再換掉節點的段落元素）
  const fightEls = new WeakMap();    // 段落元素 → { n, t0 }：框架把換過字的節點換成原文新節點的次數
  const lost = new WeakMap();        // 換過字、已離開文件的節點 → 同 owned 的紀錄（被放回來時 srcOf 照樣讀原文）
  const changedParas = new Set();    // 換過字的節點被網站寫成新字的段落（mutationTick 處理）
  // 行內重排（plans/imt-lite-web-inline-reorder.md）：照譯文的語序在同一個父元素裡搬動行內元素
  // ordered＝搬過的段落元素 → { orig（搬動前的子節點清單）, applied（搬完後的完整清單，含新建的）, made（腳本新建的文字節點）, P }；
  // 強參照（同 owned）：還原、段落作廢時放回原順序，元素離開文件時清掉
  const ordered = new Map();
  const madeText = new WeakSet();    // 腳本新建的文字節點（承載多出來的標記外文字）：所有走訪都當它不存在
  // 句段（plans/yakuru-web-sentence-split.md）：段落元素 → { kids（切的時候的直屬子節點，依先後）, ps（句段）}。只在僅譯文模式有；
  // 句段全部不在表上（段落被移除等）時 mutationTick 清掉
  const pieceGroups = new Map();
  const inlineFights = new WeakMap(); // 段落元素 → { n, t0 }：搬過的順序被網站動掉的次數（達上限 → 這一段改用現行格式，不是整段放棄）
  let inlineOff = '';                // 這一頁不用行內重排的原因（'old-server'｜'server'；空＝可以用）。每次開始翻譯重新試
  // 主文件以外的文字（plans/imt-lite-web-embedded.md）
  const pins = new Map();            // 換字前釘住送出值的 <option>（原本沒有 value 屬性）→ 我們寫的 value
  const selWatch = new Map();        // <select> → 等它進入可視範圍的選項段落（選項自己沒有版面框，觀察不到）
  const phOwned = new WeakMap();     // 換過提示字的欄位 → { orig, written }
  const iconSeen = new WeakMap();    // 量過 font-family 的元素 → { t（它直接帶的字）, c（class）, v（是不是圖示字型）}
  let seenRoots = new WeakSet();     // 已掛變動觀察的 open shadow root（觀察器解除就換新的）
  const rootStyles = new Map();      // 放了雙語樣式的 shadow root → 那個 <style>（還原時拿掉）
  const lateHosts = new Set();       // 掃到時還沒有 shadow root 的自訂元素：之後升級了要補掃
  let rootCount = 0;                 // 這次翻譯掛了觀察的 shadow root 數（診斷用）
  // 沒有網址的同源框架（plans/imt-lite-web-blank-frames.md）
  const frameDocs = new Map();       // 收進來的框架元素 → { doc, body, onLoad, miss }（文件或 body 被換掉時和這裡比對）
  let docFrames = new WeakMap();     // 收進來的框架文件 → 它的框架元素（往上找祖先穿過框架邊界用）
  let watchedDocs = new WeakSet();   // 已掛變動觀察的框架文件（觀察器解除就換新的）
  const frameCands = new Map();      // 候選：同源、about: 網址，但還沒收的框架元素 → load 監聽（依登記先後）
  const frameDirty = new Set();      // 文件／body 可能換了、剛載入完的框架元素：下一輪變動處理時核對
  let frameOverflow = false;         // 候選名單滿過（有框架沒登記到）：之後靠有上限的重看找回來
  let frameSweepDue = false;         // 該重新看一次主文件的 <iframe>
  let frameSweepAt = -Infinity;      // 上次重看的時間
  let frameSweepTimer = null;
  let frameMiss = false;             // 有收進來的框架現在不能掃（藏起來、縮小）：之後顯示出來要補掃
  let frameResizeOn = false;         // 已經在聽視窗的 resize（頁面上有這種框架才聽）
  const rootListeners = [];          // 各 shadow root 的 slotchange 監聽（和變動觀察一起掛、一起解除）
  let rootListenMax = WEB_ROOT_LISTEN_MIN;
  let slotSeen = new WeakMap();      // 宿主的子節點 → 掃到時它放進的 <slot>（之後指派變了要重來，見 slotCheck）
  const slotHosts = new Set();       // slot 指派可能變了的宿主（slot／name 屬性變動、slotchange）：下一輪變動處理時核對
  const slotDirty = new Set();       // 放進來的東西變了的 <slot>（slotchange 的對象、來源被拿掉）：空了就要掃它自己的預設內容
  let revealDue = false;
  let pageHidden = false;            // 整頁（body／<html>）藏著：顯示出來時整頁重掃
  let ballCheck = false;
  let budget = createPageBudget();   // 框架模式佔到序號時換成那個序號的（frameBudget）
  let pausedNotified = false;
  // 框架裡的字（plans/imt-lite-web-embedded.md 第 4 項）
  // 最上層：這個分頁的工作階段。sid 有框架來打招呼才產生；grants＝拿到 sid 的框架 [{ win, n }]（最多 FRAME_MAX 個）
  const tf = { sid: '', seq: 0, on: false, timer: null, beatAt: 0, grants: [], warned: false };
  // 框架：跟著的工作階段。id＝佔住序號用的隨機值（空＝還沒佔）；st／code＝回報給最上層的狀態
  const fs = frame ? { sid: frame.sid, n: frame.n, origin: frame.origin, id: '', mode: 'dual', st: 'off', code: '', timer: null, following: false } : null;
  // 同源大框架裡的 Alt+A（A126）。最上層：topId＝這一頁的識別（有同源框架打招呼才產生、寫到 <html>）；toggleWait＝等憑證傳到的
  // frame-toggle [{ nonce, href }]；toggleSeen＝收過的 nonce（重放不認）。框架：frameKeyOn＝已經在聽 Alt+A（大框架才聽）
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
  const keepListeners = [];         // 只有還原原文才拿掉的監聽（停下來後頁面上還有譯文，要繼續照顧）
  // 懸浮球
  let ballHost = null;
  let ballEl = null;
  let ballLabelEl = null;            // 球上的字（介面語言換了要改，見 relangBall）
  let bubbleEl = null;
  let bubbleTimer = null;
  let ballReadds = 0;
  let ballLook = '';
  let drag = null;
  const dragListeners = [];
  let suppressClick = false;
  let autoRetried = false;
  let sitePlayerOpen = false;        // 站內播放器（Prime Video）開著：和瀏覽器全螢幕一樣藏球
  let ballRoot = null;               // 球的 closed shadow root（小面板也放這裡）
  let panelEl = null;
  let pnl = null;
  const panelListeners = [];
  let panelMsg = '';
  let saving = null;                 // 寫入中 { key, shown }
  let settingsEpoch = 0;             // liveView 每換一次加一
  let reading = null;                // 進行中的設定讀取
  let memoModel;                     // 對照表（memo）裡的譯文是哪個網頁模型翻的（undefined＝還沒讀過設定）。框架每輪把 liveView 清掉重讀，所以另外記
  // 引擎世代（plans/yakuru-claude-onboarding.md）：Claude Code 沒裝／沒登入時伺服器暫時改用 Google，設定的模型不變。
  // engineSeen＝伺服器說的實際引擎 { model（當時設定的模型）, engine }（/api/settings 的 meta.webpageEngine，或批次回應的 fallback）；
  // null＝舊伺服器或還沒讀到。memoEngine＝對照表裡的譯文實際是哪個引擎翻的（undefined＝還沒定）
  let engineSeen = null;
  let memoEngine;
  let fallbackNoted = null;          // 已提示過「暫時用 Google」的頁（pageKey；每頁一次）
  let inlineMin = 2;                 // 伺服器收的行內重排最少單位數（meta.inlineMinUnits；還沒讀到、舊伺服器＝2）
  let webModels;                     // 面板可選的網頁模型：undefined＝還沒讀到；null＝舊伺服器（沒有 meta.webpageModels）；陣列＝清單
  let startTrigger = '';
  // 頁面標題（plans/imt-lite-web-page-title-context.md）：段落的 P.tctx＝翻這段時用的標題（null＝不因標題重送）
  let tmo = null;                    // 觀察 <head>（<title> 的字被改、整個 <title> 被換掉）
  let titleTimer = null;             // 標題變動的去抖動計時器（WEB_TITLE_SETTLE_MS）
  let titleSeen = '';                // 上一次穩定下來的標題（正規化後）
  let titleRounds = 0;               // 這一頁因標題變動重送了幾輪（換頁歸零）
  let titleCapped = false;           // 這一頁的重送輪數用完了（之後標題再變也不重送）
  let titleDiagLen = -1;             // 上一次記 web-title 時的標題長度（-1＝這一頁還沒記）

  function view() { return liveView || cacheView; }
  function uiLang() { return pickUiLang(view().uiLang || readStored('uiLang', ''), navigatorLang()); }

  // 例外一律收在這裡：記一行、拿掉自己動過的東西、整個網頁翻譯停到重新整理（不影響字幕與載入器）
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
    try { restore('error'); } catch (_) { /* 忽略 */ }
    try { if (fs) frameStop('error', 'error'); } catch (_) { /* 忽略 */ }
    dead = true;
    for (const [target, type, fn, opts] of idleListeners.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { /* 忽略 */ }
    }
    unlistenAll(panelListeners);
    try { if (ballHost) ballHost.remove(); } catch (_) { /* 忽略 */ }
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
      try { target.removeEventListener(type, fn, opts); } catch (_) { /* 忽略 */ }
    }
  }

  // ---- 請求：選項與標頭用無原型物件（網頁在 Object.prototype 埋的 setter 收不到）----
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
    if (frame) return 1;   // 框架同時只送 1 批（修訂 5）
    // 同步送法與號碼牌同一個上限：請求帶 redirect:'manual'＋不重複網址後，瀏覽器不再把它們排成一筆一筆（makeParallelXhr）
    return Math.max(1, Math.min(view().concurrency, WEB_MAX_INFLIGHT));
  }

  // ---- open shadow DOM（plans/imt-lite-web-embedded.md 第 3 項）：掃描、擷取文字、往上找祖先都照「畫面上的樹」走 ----
  // 元素的 open shadow root（closed 的讀不到 → null，照舊只走它自己的子節點）
  function openRoot(el) {
    let sr = null;
    try { sr = el && el.nodeType === 1 ? el.shadowRoot : null; } catch (_) { sr = null; }
    return sr && sr.nodeType === 11 && sr.host === el ? sr : null;
  }

  // 往上一層（closest／parentNode 跨不出 shadow root，往上找祖先一律用這個）：
  // 放進 <slot> 的節點 → 那個 slot；shadow root 的子節點 → 宿主；其餘 → parentNode
  function upOf(n) {
    if (!n) return null;
    let slot = null;
    try { slot = n.assignedSlot || null; } catch (_) { slot = null; }
    if (slot) return slot;
    const p = n.parentNode;
    if (p && p.nodeType === 9 && !isMain(p)) return frameElOf(p);   // 框架文件的 <html> → 框架元素（穿過框架邊界）
    return p && p.nodeType === 11 && p.host ? p.host : (p || null);
  }

  // 走訪用的子節點：有 open shadow root 的元素 → shadow root 的子節點（它自己的子節點只有放進 <slot> 的才畫得出來，從 slot 走到）；
  // <slot> → 放進來的節點（沒有就是它自己的預設內容）；其餘 → childNodes。走到的 shadow root 順手掛上變動觀察
  function kidsOf(el) {
    const sr = openRoot(el);
    if (sr) {
      watchRoot(sr);
      return sr.childNodes || [];
    }
    const tag = tagOf(el);
    if (tag === 'IFRAME') {
      // 沒有網址的同源框架：畫面上接在它底下的是框架文件的 body（走到時順手記下來、掛變動觀察）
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
      lateHosts.add(el);   // 自訂元素還沒有 shadow root（還沒升級、或是 closed）：之後再看一次
    }
    return el.childNodes || [];
  }

  // 每個走到的 open shadow root 掛變動觀察（設定同主文件；同一個觀察器，halt／還原時一起解除）；
  // 另外聽 slotchange（不會傳出 shadow root，只能各自聽）：程式指派（slot.assign）沒有任何屬性變動
  function watchRoot(sr) {
    if (!mo || seenRoots.has(sr)) return;
    seenRoots.add(sr);
    try {
      mo.observe(sr, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
      rootCount++;
      if (rootListeners.length >= rootListenMax) pruneRootListeners();
      listen(rootListeners, sr, 'slotchange', (e) => onSlotChange(sr, e));
    } catch (_) { /* 忽略 */ }
  }

  // 宿主已離開文件的 shadow root 不再聽（清單不會一直長；宿主之後放回來、再走到時重新掛）
  function pruneRootListeners() {
    const keep = [];
    for (const rec of rootListeners.splice(0)) {
      const sr = rec[0];
      if (sr.host && sr.host.isConnected) { keep.push(rec); continue; }
      try { sr.removeEventListener(rec[1], rec[2], rec[3]); } catch (_) { /* 忽略 */ }
      seenRoots.delete(sr);
    }
    for (const rec of keep) rootListeners.push(rec);
    rootListenMax = Math.max(WEB_ROOT_LISTEN_MIN, keep.length * 2);
  }

  // n 放進的 <slot>（沒有 → null）
  function slotOf(n) {
    try { return (n && n.assignedSlot) || null; } catch (_) { return null; }
  }

  // n 是宿主（有 open shadow root）的子節點、卻沒放進任何 slot：畫不出來
  function unslotted(n) {
    return !!n && !!openRoot(n.parentNode) && !slotOf(n);
  }

  // 譯文元素要插成 ref 的兄弟、而 ref 是宿主的子節點：帶上 ref 的 slot 名字，和原文進同一個 slot
  // （不帶名字只進得了預設 slot，宿主沒有預設 slot 時畫不出來）。插入前設好；譯文元素拿掉時跟著走
  function slotLike(el, ref) {
    if (!ref || ref.nodeType !== 1 || !openRoot(ref.parentNode)) return;
    const name = attrOfEl(ref, 'slot');
    if (name) el.setAttribute('slot', name);
  }

  // 節點所在的 shadow root 或框架文件（在主文件裡 → null）
  function rootOf(n) {
    let top = n;
    while (top && top.parentNode) top = top.parentNode;
    if (top && top.nodeType === 11 && top.host) return top;
    return top && top.nodeType === 9 && !isMain(top) ? top : null;
  }

  // 雙語模式的譯文元素樣式進不了 shadow root／框架文件：第一次在某個 root 插譯文時放一份（id 同主文件的，掃描略過；還原時拿掉）。
  // 框架文件的放進它的 head（沒有就 <html>）；「還在不在」shadow root 看樣式的父節點是不是它，文件看樣式還接在這份文件上
  // （只換 body 時 head 裡的樣式還在，不重放）
  function styleRoot(el) {
    const sr = rootOf(el);
    if (!sr) return;
    const isDoc = sr.nodeType === 9;
    const had = rootStyles.get(sr);
    if (had && (isDoc ? had.isConnected && had.ownerDocument === sr : had.parentNode === sr)) return;   // 被網站重繪掉了就再放一份
    const st = docOf(el).createElement('style');
    st.id = WEB_STYLE_ID;
    st.textContent = WEB_PAGE_CSS;
    (isDoc ? (sr.head || sr.documentElement) : sr).appendChild(st);
    rootStyles.set(sr, st);
  }

  // ---- 沒有網址的同源內嵌框架（about:blank／srcdoc；plans/imt-lite-web-blank-frames.md）----
  // 油猴不會注入這種框架，裡面的字由這一份腳本直接掃：框架文件和 shadow root 一樣是「另一棵樹，畫面上接在某個元素底下」。
  // 不握手、不占框架名額、不另開佇列（算這一頁的一部分）；有網址的同源／跨網域框架照舊走握手那條路，這裡不碰。
  // 跨 realm：不用 instanceof；建節點用節點所在的文件（docOf）、量樣式用那份文件的視窗（computed）

  // 節點所在的文件（拿不到就當主文件）
  function docOf(ref) {
    return (ref && ref.ownerDocument) || doc;
  }

  // 節點所在的文件是編輯區（所見即所得編輯器）：designMode 開著（沒有 contenteditable 屬性，skipOf 的屬性判斷看不到）；
  // 框架文件另看 body 是不是可編輯。讀不到一律當成是（不寫）
  function docLocked(node) {
    try {
      const d = node && node.nodeType === 9 ? node : docOf(node);
      if (d.designMode === 'on') return true;
      return !isMain(d) && !!d.body && d.body.isContentEditable === true;
    } catch (_) {
      return true;
    }
  }

  // 這個元素現在在編輯區裡：所在文件是編輯區（docLocked），或它自己／祖先是 contenteditable（isContentEditable 連繼承來的都算）。
  // 掃描時 skipOf 已經照屬性排除過；這裡給「掃描之後才變成編輯區」用——送出前、寫入前、重新分類時各查一次
  // （打開 designMode 沒有任何變動通知；把外層改成 contenteditable 只有屬性變動，已掃到的段落不會重新走訪）
  function inEditor(el) {
    if (docLocked(el)) return true;
    try { return !!el && el.nodeType === 1 && el.isContentEditable === true; } catch (_) { return true; }
  }

  // 框架文件的框架元素（收進來時記的；沒記到就問它的視窗）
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

  // 節點還在畫面上的樹裡。在框架文件裡的：框架元素也要還連著、而且框架現在的文件還是這一份
  // （框架被拿掉或換了文件之後，裡面的節點對那份已丟棄的文件仍然是 isConnected）
  function alive(n) {
    if (!n || !n.isConnected) return false;
    const d = n.ownerDocument;
    if (!d || isMain(d)) return true;
    const fe = frameElOf(d);
    if (!fe || !fe.isConnected) return false;
    try { return fe.contentDocument === d; } catch (_) { return false; }
  }

  // 框架元素現在的文件：同源讀得到（丟例外或 null＝不同源，不碰）而且框架視窗的網址是 about:（about:blank／about:srcdoc）。
  // 有 http(s) 網址的同源框架油猴會注入、走握手那條路（不能兩邊都翻）；blob:／data: 不收。
  // 例外：空白框架被這一頁用 document.open() 重寫之後，瀏覽器照規格把它的網址改成呼叫那一頁的網址——沒有換頁、油猴一樣不會注入。
  // 認定條件：網址（不看 #）和這一頁相同，而且 <iframe> 沒有 src（或 src 是 about:）；真的把自己這一頁再載入一次的框架有 src，不算。
  // 已經來打過招呼的框架視窗（握手那條路在管）一律不碰
  function frameProbe(el) {
    try {
      const d = el.contentDocument;
      const w = el.contentWindow;
      if (!d || !w || d.nodeType !== 9 || isMain(d)) return null;
      const href = String(w.location.href);
      // 已經收進來的那一份文件不再看網址（之後這一頁站內換頁、網址變了，那份文件還是同一份；真的換頁會是另一個 Document）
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

  // 這份框架文件現在能不能掃：已載入而且有 body、不是編輯區、框架元素沒藏著、尺寸過 frameSizeOk（1×1 追蹤框架、收起來的廣告框架不收）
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

  // el 是不是要掃的「沒有網址的同源框架」：是就回它的文件，不是回 null。
  // 只收一層（框架元素要在主文件裡）；同頁最多 WEB_BLANK_FRAME_MAX 份。同源、about: 網址這兩關過了就先登記成候選
  // （在尺寸／可見判斷之前：一開始太小、藏著、還沒載入的，之後再看一次）
  function frameDocOf(el) {
    if (tagOf(el) !== 'IFRAME' || !isMain(docOf(el))) return null;
    const d = frameProbe(el);
    if (!d) return null;
    const rec = frameDocs.get(el);
    if (!rec) candNote(el);
    if (!frameUsable(el, d)) { if (rec) { rec.miss = true; frameMiss = true; } return null; }
    if (!rec && frameDocs.size >= WEB_BLANK_FRAME_MAX) {
      for (const k of [...frameDocs.keys()]) if (!k.isConnected) frameForget(k);   // 已離開文件的先讓出名額
      if (frameDocs.size >= WEB_BLANK_FRAME_MAX) return null;
    }
    return d;
  }

  // 登記候選並聽它的 load（翻譯中才記）。名單滿了：先淘汰已離開文件的，再淘汰登記最久的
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

  // 視窗換大小時重看框架：頁面上有這種框架才聽（跟著 activeListeners 一起解除）
  function watchResize() {
    if (frameResizeOn) return;
    frameResizeOn = true;
    listen(activeListeners, win, 'resize', onFrameResize, { passive: true });
  }

  function candDrop(el) {
    const h = frameCands.get(el);
    if (h === undefined) return;
    frameCands.delete(el);
    try { el.removeEventListener('load', h); } catch (_) { /* 忽略 */ }
  }

  // 框架文件掛變動觀察：掛在 Document 節點本身（<html>／<body> 被換掉、document.open() 重寫時，紀錄的目標是 Document 或 <html>，
  // 照樣收得到；只掛在 body 的話重寫之後就掛在已經不在文件裡的舊 body 上）。設定同主文件、同一個觀察器
  function watchDoc(d) {
    if (!mo || watchedDocs.has(d)) return;
    watchedDocs.add(d);
    try {
      mo.observe(d, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
    } catch (_) { /* 忽略 */ }
  }

  // 走訪到框架時（kidsOf）：第一次 → 記下 { doc, body }、掛觀察、聽 load；記過 → 和現在的比對（不一樣先把舊的作廢）
  function frameAdopt(el, d) {
    if (!mo) return;
    let rec = frameDocs.get(el);
    if (rec && (rec.doc !== d || rec.body !== d.body)) { frameSync(el); rec = frameDocs.get(el); }
    if (rec) { rec.miss = false; return; }
    let h = frameCands.get(el);
    if (h !== undefined) {
      frameCands.delete(el);   // 候選轉正：load 監聽沿用
    } else {
      h = g(() => onFrameLoad(el), 'web-frame-load');
      try { el.addEventListener('load', h); } catch (_) { h = null; }
    }
    frameDocs.set(el, { doc: d, body: d.body, onLoad: h, miss: false });
    docFrames.set(d, el);
    watchDoc(d);
    watchResize();
    diag('web-blank-frame', { add: 1, n: frameDocs.size });   // 只有數量
  }

  // 不再記這個框架（離開文件、變成有網址）：解除 load 監聽、放過的樣式紀錄跟著刪
  function frameForget(el) {
    const rec = frameDocs.get(el);
    if (!rec) return;
    frameDocs.delete(el);
    if (rec.onLoad) { try { el.removeEventListener('load', rec.onLoad); } catch (_) { /* 忽略 */ } }
    const st = rootStyles.get(rec.doc);
    if (st) { rootStyles.delete(rec.doc); try { st.remove(); } catch (_) { /* 忽略 */ } }
  }

  // 比對框架「現在的文件與 body」和記下來的（三個地方會問：變動紀錄的目標是框架的 Document／<html>、走訪到這個框架、框架的 load）。
  // 不一樣 → 舊文件裡的段落全部作廢（譯文拿掉、換過的字不再佔用、在途的結果回來不寫），記錄更新；回 true＝換過（呼叫端排重掃）。
  // 文件換了（改 src／srcdoc、重新載入）：樣式紀錄刪掉、新文件重新掛觀察；變成有網址或讀不到 → 不再當根。
  // 文件沒換、只換了 body（含 document.open() 重寫：同一個 Document 物件）：head 裡的樣式還接在這份文件上就留著紀錄、不重放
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
        if (st) { rootStyles.delete(old); try { st.remove(); } catch (_) { /* 忽略 */ } }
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

  // 視窗換大小：原本太小的框架可能夠大了
  function onFrameResize() {
    if (state !== 'on' || halted || (!frameCands.size && !frameDocs.size && !frameOverflow)) return;
    if (frameOverflow) frameSweepDue = true;
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  // 每輪變動處理看一次框架（和 lateHosts 同一個時機）：
  // - 收進來的：框架離開文件 → 不再記（裡面的段落由 paraAlive 清掉）；文件或 body 換了 → 重掃；之前變得不能掃（藏起來、縮小）現在又可以 → 重掃
  // - 剛 load 的、候選名單裡的：現在符合條件 → 重掃（走訪到時才正式收進來）
  // - 候選名單滿過（frameOverflow：有框架沒登記到）而且有「顯示出來」訊號或視窗換大小：重新看主文件的前 WEB_FRAME_SWEEP_MAX 個 <iframe>，
  //   符合條件的一律重掃（和名單滿不滿無關）；最短隔 WEB_FRAME_SWEEP_GAP_MS，沒到就等到了再看一次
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
      if (paraOf(el)) frameAdopt(el, d);   // 在已登記的段落裡：段落文字沒變就不會重新走訪，這裡直接收
      hit(el);
    };
    for (const el of [...frameDirty]) if (el.isConnected) retry(el);
    frameDirty.clear();
    for (const el of [...frameCands.keys()]) {
      if (!el.isConnected || !frameProbe(el)) { candDrop(el); continue; }   // 離開文件、變成有網址或讀不到了：不再記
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
      if (frameDocs.has(el) || frameCands.has(el)) continue;   // 上面看過了
      retry(el);
    }
  }

  function frameSweepTick() {
    frameSweepTimer = null;
    if (state !== 'on' || halted || !frameSweepDue) return;
    if (mutTimer === null) mutationTick();   // 已經排了一輪的話，那一輪會看
  }

  // ---- 下拉選單選項、輸入框提示字（plans/imt-lite-web-embedded.md 第 1、2 項；只在僅譯文模式）----
  // 包住 el 的 <option>（el 自己或往上幾層；碰到 <select> 就停）
  function optionUp(el) {
    let n = el;
    for (let i = 0; n && n.nodeType === 1 && i < 4; i++, n = upOf(n)) {
      const tag = tagOf(n);
      if (tag === 'OPTION') return n;
      if (tag === 'SELECT') return null;
    }
    return null;
  }

  // 選項所屬的 <select>（<optgroup> 裡的往上一層）
  function selectUp(opt) {
    let n = upOf(opt);
    for (let i = 0; n && n.nodeType === 1 && i < 3; i++, n = upOf(n)) if (tagOf(n) === 'SELECT') return n;
    return null;
  }

  // 沒有 value 屬性的 <option> 送出值就是它的文字：換字前先把原本的值釘成 value 屬性（修訂 1），表單送出值不變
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

  // 這一段不再佔用選項的字：沒有別的段落還在用就拿掉釘上去的 value（還是我們寫的那個值才拿）。P 沒給＝不管誰在用都拿掉
  function unpinOption(opt, P) {
    const pin = pins.get(opt);
    if (!pin) return;
    if (P) { pin.users.delete(P); if (pin.users.size) return; }
    pins.delete(opt);
    if (attrOfEl(opt, 'value') === pin.v) { try { opt.removeAttribute('value'); } catch (_) { /* 忽略 */ } }
  }

  // 欄位的提示字要不要翻（webPlaceholderWanted）：只在這裡讀欄位的名稱類屬性做判斷，送出的只有提示字
  function phWanted(el) {
    let typeProp = '';
    try { typeProp = typeof el.type === 'string' ? el.type : ''; } catch (_) { typeProp = ''; }
    return webPlaceholderWanted({
      tag: tagOf(el), type: attrOfEl(el, 'type'), typeProp, name: attrOfEl(el, 'name'), id: attrOfEl(el, 'id'),
      placeholder: attrOfEl(el, 'placeholder'), ariaLabel: attrOfEl(el, 'aria-label'), autocomplete: attrOfEl(el, 'autocomplete'),
    });
  }

  // 欄位略過的原因（欄位本身在 skipOf 一律是 'form'，提示字另外看）：不翻譯標記、藏著
  function phSkip(el) {
    if (String(attrOfEl(el, 'translate') || '').toLowerCase() === 'no') return 'no-translate';
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('notranslate')) return 'no-translate';
    const why = hiddenReason(el);
    if (why && hiddenSeen.size < WEB_REVEAL_MAX) hiddenSeen.add(el);
    return why;
  }

  // 提示字該當成原文的值：換過、目前值還是我們寫的 → 記憶體裡的原文；否則照目前的值
  function phSrc(el) {
    const v = attrOfEl(el, 'placeholder');
    const r = phOwned.get(el);
    return r && v === r.written ? r.orig : String(v === null ? '' : v);
  }

  // 放回提示字的原文（目前值仍是我們寫的才放回；網站改寫過的保留網站的值）
  function restorePh(el) {
    const r = phOwned.get(el);
    if (!r) return;
    phOwned.delete(el);
    if (attrOfEl(el, 'placeholder') === r.written) { try { el.setAttribute('placeholder', r.orig); } catch (_) { /* 忽略 */ } }
  }

  // ---- 段落偵測（設計第 4 節）----
  // 強制略過的子樹：回原因；'own'＝自己插入的節點（不算被跳過的內容）
  // noCode：不看「程式碼標籤」那一條（extractPara 判斷行內的 <kbd>／<samp>／<var> 其餘條件時用）
  function skipOf(el, noCode) {
    const tag = tagOf(el);
    // 沒有網址的同源框架（frameDocOf）不算媒體：走進去掃它的文件；其餘框架照舊整個略過
    if (WEB_SKIP_MEDIA.has(tag) && !(tag === 'IFRAME' && frameDocOf(el))) return 'media';
    if (!noCode && WEB_SKIP_CODE.has(tag)) return 'code';
    if (WEB_SKIP_FORM.has(tag) && !(WEB_FORM_TEXT.has(tag) && inPlace())) return 'form';
    const id = el.id;
    if (attrOfEl(el, 'data-imt-tr') !== null || id === BALL_ID || id === LAYER_ID || id === SELECTION_HOST_ID || id === INPUT_HOST_ID || id === WRITE_HOST_ID || id === IMAGE_HOST_ID || id === LIVE_HOST_ID || id === 'dv-web-player') return 'own';
    if (docLocked(el)) return 'editable';   // 所在文件是編輯區（designMode；主文件也適用）：使用者的草稿不送、不改
    const ce = attrOfEl(el, 'contenteditable');
    if (ce !== null && String(ce).toLowerCase() !== 'false') return 'editable';
    const role = String(attrOfEl(el, 'role') || '').toLowerCase();
    if ((role === 'textbox' || role === 'combobox') && tag !== 'SELECT') return 'editable';   // <select role="combobox"> 是原生選單，不是輸入區
    if (String(attrOfEl(el, 'translate') || '').toLowerCase() === 'no') return 'no-translate';
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('notranslate')) return 'no-translate';
    // 選項看不看得到跟著它的 <select>：標了 hidden 的選項（「請選擇」那種預設項）選中時照樣顯示在收合的選單上
    if (tag === 'OPTION') return '';
    return hiddenReason(el);
  }

  // 看不到：hidden、aria-hidden="true"、display:none、visibility:hidden（skipOf 與整頁判斷共用）
  function isHiddenEl(el) {
    return hiddenReason(el) === 'hidden';
  }

  // 看不到的原因：'hidden'｜'sr-only'（只給讀屏的文字，不翻、保持原樣）｜''（web-fixes2 步驟 7）
  function hiddenReason(el) {
    if (attrOfEl(el, 'hidden') !== null || attrOfEl(el, 'aria-hidden') === 'true') return 'hidden';
    const cs = computed(el);
    if (!cs) return '';
    if (cs.visibility === 'hidden') return 'hidden';
    if (cs.display === 'none') return 'hidden';
    return srOnlyStyle(cs) ? 'sr-only' : '';
  }

  // visually-hidden：寬高都 ≤1px，且有 clip／clip-path 裁切，或 absolute／fixed 搭配 overflow:hidden
  function srOnlyStyle(cs) {
    const w = parseFloat(String(cs.width || ''));
    const hgt = parseFloat(String(cs.height || ''));
    if (!(w <= 1 && hgt <= 1)) return false;
    const clip = String(cs.clip || '').trim();
    const clipPath = String(cs.clipPath || '').trim();
    if ((clip && clip !== 'auto') || (clipPath && clipPath !== 'none')) return true;
    return /^(absolute|fixed)$/.test(String(cs.position || '')) && /hidden|clip/.test(String(cs.overflow || ''));
  }

  // skipOf＋把「因藏著而略過」的元素記下來（挑段落、擷取文字、祖先檢查都用這個）
  function skipNote(el, noCode) {
    const why = skipOf(el, noCode);
    if ((why === 'hidden' || why === 'sr-only') && hiddenSeen.size < WEB_REVEAL_MAX) hiddenSeen.add(el);
    return why;
  }

  // 範圍外的區塊（設計第 4 節「翻譯範圍」）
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

  // 框架文件的 body：一律當區塊（段落不跨框架邊界——框架外的字和框架裡的字不併成一段；重掃也只需要從它開始）
  function isFrameBody(el) {
    if (tagOf(el) !== 'BODY') return false;
    const d = el.ownerDocument;
    return !!d && !isMain(d) && d.body === el;
  }

  // 第一個自己和祖先都沒被排除的 main（只對候選往上查，不對每個元素算樣式）；都不合格回 null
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
    // body／<html> 本身看不到：這一輪不挑段落（翻譯中記下來，顯示出來時整頁重掃）
    if (isHiddenEl(body) || isHiddenEl(doc.documentElement)) { pageHidden = true; return null; }
    const scope = view().webpage.scope;
    if (scope === 'main') {
      const m = findMain(body);
      if (m) return { el: m, scope, inSec: true };
    }
    return { el: body, scope, inSec: false };
  }

  // 計算後 display 是區塊系（不是 inline／inline-block／inline-flex…、contents、none）
  function isBlockDisplay(d) {
    const s = String(d || '').trim();
    return s !== '' && !/^(inline|contents|none|ruby|run-in)/.test(s);
  }

  // 祖先（不含自己、到 body 為止）有沒有連結或按鈕：在控制項裡面的子元素不依 display 拆段（重掃與初次掃描要一致）
  function inCtlUp(el) {
    for (let n = upOf(el); n && n.nodeType === 1 && n !== doc.body; n = upOf(n)) if (isLinkEl(n)) return true;
    return false;
  }

  // 挑段落：最底層「有文字、裡面沒有其他含文字的區塊」的區塊元素是一段；LI 有前置文字＋巢狀清單時只取前置文字。
  // web-fixes2（步驟 2、6、修訂 5）：
  // - 區塊有兩種：標籤是區塊（hard）、看實際 display 才是區塊（soft：display 是區塊系、或父層是 flex／grid 容器的子項）。
  //   soft 只有在同層有兩個以上的帶字單位時才各自成段（只有一個時照舊併進上一層），控制項（連結、按鈕）裡面不拆。
  // - 混合容器（區塊和行內混在同一層）不收整段：區塊各自成段；行內的連續節點裡，每個連結／按鈕各自成段（譯文放在它裡面），
  //   其餘純文字片段合成一段（只有一個元素就用那個元素；有裸文字的片段以第一個節點為鍵、譯文接在片段後面）。
  // ctx：{ scope, inSec, self }；self＝根本身也可以是一段（重新分段時）。scope／inSec 交給 extractPara 套同一個判斷
  // 內嵌內容（plans/imt-lite-web-embedded.md）：子節點一律經 kidsOf 走（open shadow root、<slot>）；僅譯文模式下
  // <option> 一律自成一段（<select> 自己不成段）、有提示字的欄位回一筆 { el, ph: true }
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
        text: false, blockText: false, lead: false, ownText: false, ctrls: [], seq: [], cur: null,
      };
    };
    const emit = (el, prefix, ord, inSec) => out.push({ el, prefix, order: ord, scope: ctx.scope, inSec });
    const addRun = (f, m) => {
      if (!f.cur) { f.cur = { kind: 'run', nodes: [], text: false }; f.seq.push(f.cur); }
      f.cur.nodes.push(m);
      if (m.hasText) f.cur.text = true;
    };
    // 一段行內節點 → 連結／按鈕各自一段，其餘連續的合成一段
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
      for (const m of run.nodes) {
        if (m.el && m.ctl && m.hasText) { flush(); emit(m.el, false, m.order, m.inSec); continue; }
        if (m.el && m.hasText && !m.ownText && m.ctrls.length) { flush(); for (const c of m.ctrls) emit(c.el, false, c.order, c.inSec); continue; }
        group.push(m);
      }
      flush();
    };
    const emitSegments = (f) => {
      // LI 前置文字＋巢狀清單：照舊整段一個 prefix 段（到第一個區塊標籤為止，和 extractPara 的 prefixOnly 一致）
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
      if (!f.kids) f.kids = movedKids(f.el) || kidsOf(f.el);   // 行內重排搬過的段落：照搬動前的順序、不含腳本新建的文字節點
      const kids = f.kids;
      if (f.i < kids.length) {
        const n = kids[f.i++];
        if (n.nodeType === 3) {
          if (madeText.has(n)) continue;   // 腳本新建的文字節點：不是網站的字
          const has = /\S/.test(n.nodeValue || '');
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
        // 欄位本身照舊略過；只有提示字另外成一筆（敏感欄位、藏著的、標了不翻譯的不收）
        if (fields && WEB_FIELD_TAGS.has(tag) && phWanted(n) && !phSkip(n)) out.push({ el: n, ph: true, prefix: false, order: order++, scope: ctx.scope, inSec: f.inSec });
        if (tag === 'RT' || tag === 'RP' || skipNote(n) || landmark(n, tag, f.inSec, ctx.scope)) continue;
        stack.push(frame(n, tag, f.inSec || WEB_SECTIONING.has(tag), f));
        continue;
      }
      stack.pop();
      const parent = stack.length ? stack[stack.length - 1] : null;
      let textRuns = 0;
      let softs = 0;
      for (const e of f.seq) { if (e.kind === 'soft') softs++; else if (e.kind === 'run' && e.text) textRuns++; }
      // 混合：有含字的區塊（hard，或本身已拆開的 soft），或 soft 和其他帶字單位合計兩個以上；根不能成段時一律拆
      const mixed = f.blockText || (softs >= 1 && softs + textRuns >= 2) || (!parent && !f.isBlock);
      if (mixed) emitSegments(f);
      if (f.isBlock && !mixed && !f.soft && f.text) emit(f.el, false, f.order, f.inSec);
      if (!parent) continue;
      // 框架（沒有網址的同源框架，見 frameDocOf）：裡面的段落各自成段，對外層來說和以前一樣是一個略過的元素
      // （外層不因為框架裡有字而變成混合容器、也不把框架裡的字併進自己的段落）
      if (f.tag === 'IFRAME') continue;
      if (f.isBlock || (mixed && (f.text || f.blockText))) {
        if (f.soft && !mixed && f.text) {
          // soft 區塊先當候選：上一層決定要拆（各自成段）還是整段（併進去）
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
      // 行內元素：文字算在上一層，自己是上一層的一個行內節點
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

  // el 自己直接帶的字是不是圖示字型的連字（圖示名稱）。kids＝它的子節點；cs＝已經量好的樣式（沒有就需要時才量）。
  // 先看 class（material-icons／material-symbols…）；沒中才量 font-family，而且只量「沒有子元素、字很短、只有英數底線」的元素。
  // 只管 el 直接帶的文字節點：子元素各自判斷，不因為祖先用了圖示字型就整片略過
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

  // 元素是不是簽名容器（webSigCode）
  function sigEl(n) {
    return webSigCode(tagOf(n), attrOfEl(n, 'class'));
  }

  // 段落根元素自己或它的祖先（往上到 <body> 為止、不含；跨 shadow root 走宿主）是簽名容器：collectParas 會在巢狀區塊、
  // flex／grid 子項、單獨的連結處把一個簽名容器切成好幾段，子段落的根元素自己沒有簽名 class。
  // 不記結果：class 與位置都可能被網站改掉，每次重走（每層只讀一次 class 屬性）
  function inSigContainer(el) {
    for (let n = el; n && n.nodeType === 1; n = upOf(n)) {
      const tag = tagOf(n);
      if (tag === 'BODY' || tag === 'HTML') return false;
      if (sigEl(n)) return true;
    }
    return false;
  }

  // 擷取段落文字：強制略過的子樹與範圍外的區塊跳過；<rt>／<rp> 不算、<br> 當空白；圖示字型的連字（iconTextEl）不收、原樣留著。
  // 回 { text, codeOnly, iconOnly, src, tnodes, tmpl }：tnodes＝有字的文字節點（依 DOM 順序：{ node, text（壓過空白）, code }），
  // tmpl＝tnodes 的序號與空白（' '），原地換字的標記與接回一整段都照它排。文字節點一律經 srcOf 讀（換過字的讀原文）。
  // iconOnly＝整段只有圖示名稱（沒有別的字）
  function extractPara(el, prefixOnly, ctx, nodes) {
    const scope = ctx && ctx.scope;
    const parts = [];
    const tnodes = [];
    const tmpl = [];
    let all = 0;
    let code = 0;
    let wordy = false;   // 程式碼以外的字有字母
    let icons = 0;
    const perEl = new Map();
    let src = el;
    let srcChars = 0;
    const stack = [];
    const SEP = {};
    const itemsOf = (node) => { const cs = computed(node); return !!cs && /flex|grid/.test(String(cs.display || '')); };
    // nodes：片段段落只讀這幾個（仍在 el 底下的）節點
    // 行內重排搬過元素的段落（movedKids）：照搬動前的順序讀、略過腳本新建的文字節點——重新取文字時 text、tnodes 和搬動前相同，
    // 不會被當成「文字變了」而一直重翻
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
      const icon = iconTextEl(node, all0, cs);   // node 直接帶的文字節點是圖示名稱
      for (let i = list.length - 1; i >= 0; i--) stack.push([list[i], inCode, inSec, items, icon && list[i].nodeType === 3]);
    };
    // 段落在簽名容器裡（自己或祖先帶簽名 class）：一開始就當程式碼
    pushKids(el, inSigContainer(el), !!(ctx && ctx.inSec), true, null);
    while (stack.length) {
      const [n, inCode, inSec, inItems, isIcon] = stack.pop();
      if (n === SEP) { parts.push(' '); tmpl.push(' '); continue; }
      if (n.nodeType === 3) {
        if (madeText.has(n)) continue;   // 腳本新建的文字節點（被網站連同兄弟搬到別的父元素時 movedKids 濾不到）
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
          // 雙語譯文行的樣式來源＝帶最多「要翻的字」的元素；程式碼裡的字不算（不然譯文行會抄到 <code>／<kbd> 的等寬小字與字色）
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
      if (tag === 'IFRAME') continue;   // 框架裡的字不算外層段落的（裡面的段落各自成段，見 collectParas）
      // 跳過的子樹（含只給讀屏的文字、自己插的譯文）與範圍外的區塊：不收、原樣留著
      let why = skipNote(n);
      // 句子裡的按鍵／範例輸出／變數（行內的 <kbd>／<samp>／<var>）：和行內 <code> 同一個待遇——收進句子、標成程式碼
      // （不翻、不寫；行內重排時是原樣單位）。整個略過的話送出去的句子中間少一塊、譯文語序對不上。
      // 區塊樣式的、其餘略過條件成立的（藏著、可編輯）照舊整個略過。
      // 標了不翻譯（translate="no"／.notranslate）的行內程式碼（Sphinx 的 <code class="… notranslate">）也一樣收進來；
      // 一般元素上的不翻譯標記（品牌名那種 <span>）不動、照舊整個略過
      // 簽名容器（webSigCode：Sphinx 的 sig-name／sig-param、javadoc 的 member-signature、rustdoc 的 code-header…）和 <code> 同一個待遇
      let lit = false;
      const sig = !inCode && sigEl(n);
      const codey = inCode || tag === 'CODE' || WEB_INLINE_LITERAL.has(tag) || sig;
      if ((why === 'code' && WEB_INLINE_LITERAL.has(tag)) || (why === 'no-translate' && codey)) {
        const lcs = computed(n);
        if (!(lcs && isBlockDisplay(lcs.display))) {
          // 藏著的不記進 hiddenSeen：revealCheck／ancestry 對這些元素一律回「略過」，記了也不會重掃、只會佔名額
          if (why === 'code') why = skipOf(n, true);
          if (why === 'no-translate') why = hiddenReason(n);   // skipOf 的不翻譯標記排在「藏著」前面：這裡補看藏不藏
          lit = !why;
        }
      }
      if (why || landmark(n, tag, inSec, scope)) continue;
      // 區塊系 display 或 flex／grid 子項：前後用空白隔開（按鈕裡的 block 子元素不黏字，web-fixes2 步驟 6）
      const ncs = inItems ? null : computed(n);
      const sep = inItems || (!!ncs && isBlockDisplay(ncs.display));
      if (sep) { parts.push(' '); tmpl.push(' '); stack.push([SEP]); }
      pushKids(n, inCode || lit || tag === 'CODE' || sig, inSec || WEB_SECTIONING.has(tag), false, ncs);
    }
    // 只有程式碼：全部的字都在程式碼裡，或程式碼以外的字沒有任何字母（<kbd>Ctrl</kbd>+<kbd>C</kbd>、<code>a</code> + <code>b</code>）
    return { text: normalizeWebText(parts.join('')), codeOnly: all > 0 && (code === all || (code > 0 && !wordy)), iconOnly: all === 0 && icons > 0, src, tnodes, tmpl };
  }

  // 文字節點該當成原文的值：換過字、目前值還是我們寫的 → 記憶體裡的原文；否則照目前的值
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

  // 變動觀察器手上還沒送出的紀錄（搬動前先拿出來處理掉網站的；搬完再拿一次丟掉自己造成的）
  function takeMo() {
    try { return mo && typeof mo.takeRecords === 'function' ? mo.takeRecords() : []; } catch (_) { return []; }
  }

  // 搬過元素的段落，子節點的成員或先後被網站動過（增減子節點、或只是把既有節點搬回原本的順序）
  function orderBroken(el, P) {
    const rec = ordered.get(el);
    return !!rec && (!P || rec.P === P) && !sameList(el.childNodes || [], rec.applied);
  }

  // 走訪用的子節點（只有搬過元素的段落元素有；其他回 null、照 kidsOf）：
  // 順序沒被網站動過 → 搬動前的順序（文字與文字節點的先後和搬動前一樣）；被動過 → 目前的順序去掉腳本新建的文字節點
  // （onParaChanged 會先看 orderBroken 作廢重來；其他呼叫端讀到的文字和原本不同，照「文字變了」處理）
  function movedKids(el) {
    const rec = ordered.get(el);
    if (!rec) return null;
    const now = el.childNodes || [];
    if (sameList(now, rec.applied)) return rec.orig;
    return Array.from(now).filter((k) => !(k.nodeType === 3 && madeText.has(k)));
  }

  // 這一段能不能用行內重排（計畫「一」的條件；送出前 formOf 和寫入前 writeInline 用同一個）。
  // 可以 → { ok: true, kids（段落元素的子節點）, a／b（第一個／最後一個帶內容的子節點位置）, free（帶字的直屬文字節點位置）,
  //          els（各單位的元素，依網頁上的先後）, kinds（'text'＝可翻｜'keep'＝原樣）, unitOf（各文字節點屬於第幾個單位，直屬文字 -1）, tn }
  // 不行 → { ok: false, why }（why 只是分類字樣，不含內容）
  function inlineEligible(P) {
    const no = (why) => ({ ok: false, why });
    if (!inPlace() || P.ph || P.opt || (P.frag && !P.piece) || P.prefix) return no('mode');
    if (view().webpage.inlineReorder === false) return no('setting');
    if (inlineOff) return no('off');
    if (P.noInline) return no('para');
    if (P.tn.length < 2) return no('few');
    // 外殼（plans/imt-lite-web-inline-box.md）：段落元素底下只有一個帶字的子元素、全部的字都在它裡面，而它裡面又夾著行內元素
    // （<li><a>4.3. The <code>range()</code> Function</a></li>）→ 在段落這一層是「一個單位裡好幾個文字節點」（nested）。
    // 這時往裡走一層，把那個子元素當成搬動的範圍（box）；最多走 WEB_INLINE_BOX_DEPTH 層。外殼旁邊不帶字的節點都不動
    let q = inlineAt(P, P.el);
    for (let depth = 0; !q.ok && q.inner && depth < WEB_INLINE_BOX_DEPTH; depth++) q = inlineAt(P, q.inner);
    return q;
  }

  // el＝搬動的範圍（段落元素，或它裡面唯一帶字的那層外殼）。回傳同 inlineEligible，多 box＝el；
  // 不行而且原因是「唯一的單位裡有好幾個文字節點」時多 inner＝那個單位的元素（可以再往裡走）
  function inlineAt(P, el) {
    const no = (why) => ({ ok: false, why });
    // 只做主文件裡的普通元素：shadow root 裡的、<slot>、有 open shadow root 的照現行格式
    if (tagOf(el) === 'SLOT' || openRoot(el) || rootOf(el)) return no('shadow');
    const kids = movedKids(el) || Array.from(el.childNodes || []);
    const at = new Map();
    kids.forEach((k, i) => at.set(k, i));
    // 每個文字節點在哪個直屬子節點底下（照 parentNode 往上：跨 shadow root、slot 指派進來的走不到 → 不用）
    const unitAt = new Map();   // 直屬元素子節點的位置 → 它底下的文字節點序號（Map 依插入順序＝網頁上的先後）
    const free = new Set();     // 帶字的直屬文字節點的位置
    let last = -1;
    for (let i = 0; i < P.tn.length; i++) {
      let c = P.tn[i].node;
      for (let hop = 0; c && c.parentNode !== el && hop < 64; hop++) c = c.parentNode;
      const k = c && c.parentNode === el ? at.get(c) : undefined;
      if (k === undefined || k < last) return no('tree');
      last = k;
      if (c.nodeType === 3) { free.add(k); continue; }
      const list = unitAt.get(k);
      if (list) list.push(i); else unitAt.set(k, [i]);
    }
    // 單位：可翻（整個元素恰好一個文字節點，有字母、不是程式碼；或 nestedHost 說可以合併的多個文字節點）或原樣（裡面的字都沒有字母或都是程式碼）；
    // 其他的不支援（nested）
    const els = [];
    const kinds = [];
    const hosts = [];   // 可翻單位的譯文寫進哪個文字節點（P.tn 的序號；原樣單位 -1）
    const unitOf = new Array(P.tn.length).fill(-1);
    let words = 0;
    let formula = 0;   // 因為公式樣而當成原樣的單位數（診斷用）
    const wm = webEngine();   // 暫時改用 Google 時照 Google 的規則
    for (const [k, list] of unitAt) {
      let real = list.filter((i) => !P.tn[i].code && WEB_LETTER_RE.test(P.tn[i].text));
      // 帶字的引用標記拆成好幾個文字節點（日文維基的 [注釈 1]＝「[」「注釈」「 1」「]」）：當原樣單位——不翻、整個跟著搬
      // （和 [17] 同一種待遇；不這樣整段會因為 nested 退回舊格式）。只有一個文字節點的照舊當可翻單位，不改既有行為
      if (real.length && list.length !== 1 && webCiteMark(tagOf(kids[k]), list.map((i) => P.tn[i].text))) real = [];
      // 公式樣的單位（webFormulaUnit：O₂、N_A、10²³ mol⁻¹、[a]）同樣當原樣單位。只在 PLaMo：它在舊格式常照中文語序搬格子、對不上；
      // Google、Claude 送出的請求不變。只用在句段與 WEB_MARK_MAX 個文字節點以內的段落：更長的段落整段一筆太大，模型慢時（顯示卡降頻）
      // 會在伺服器逾時、又整段重送，所以照舊先切句（plans/yakuru-web-sentence-split.md），句段再套這條規則
      if (wm === 'plamo' && (P.piece || P.tn.length <= WEB_MARK_MAX) && real.length && list.length !== 1
        && webFormulaUnit(formulaNodes(P, kids[k], list))) { real = []; formula++; }
      let host = real.length ? list[0] : -1;
      if (real.length && list.length !== 1) {
        // 單位裡又夾格式（plans/yakuru-inline-nested-unit.md）：外殼路走得通時照舊往裡走；走不通而且 nestedHost 說安全
        // （Google／PLaMo）→ 整個單位當一個可翻單位，譯文寫進主節點、其他文字節點清空（planInline）
        const inner = unitAt.size === 1 && !free.size ? kids[k] : null;
        host = inner ? -1 : nestedHost(P, kids[k], list);
        if (host === -1) return { ok: false, why: 'nested', inner };
      }
      if (real.length) words++;
      for (const i of list) unitOf[i] = els.length;
      els.push(kids[k]);
      kinds.push(real.length ? 'text' : 'keep');
      hosts.push(host);
    }
    // 可翻單位至少 2 個。Google／PLaMo 會照譯文語序搬標籤，舊格式（每格照原順序）常對不上 → 伺服器收 1 個單位時，1 個也用新格式
    // （Claude 不變：照順序寫得好，放寬只會讓快取鍵變、不用預熱池；plans/imt-lite-web-inline-single.md）
    // 同樣的理由，只有原樣單位（行內程式碼、引用編號）的段落也用新格式：舊格式下 Google 會把字挪進程式碼那一格
    // （`body` 變「正文」、`fetch()` 被拆開）；新格式的原樣單位不寫、只跟著搬（plans/imt-lite-web-inline-code.md）
    if (inlineMin === 1 && (wm === 'google' || wm === 'plamo') ? els.length < 1 : words < 2) return no('few');
    if (els.length > WEB_MARK_MAX) return no('long');
    // 第一個到最後一個帶內容的子節點之間，只能有帶內容的節點、只有空白的文字、註解（<br>、圖片、圖示、略過的子樹都不行：
    // 搬動的元素不可跨過它們）；頭尾外側的不受限、留在原地
    // 例外（plans/imt-lite-web-inline-filler.md）：不佔畫面的元素（display:none，如維基段落裡的 <link>）留在原本的位置
    // （fixed，同註解）；只裝空白的行內元素（<span>&nbsp;</span>）搬到這段範圍的最後（spacers）——兩種都不寫、不移除
    let a = -1;
    let b = -1;
    for (let k = 0; k < kids.length; k++) if (free.has(k) || unitAt.has(k)) { if (a === -1) a = k; b = k; }
    const fixed = new Set();
    const spacers = new Set();
    for (let k = a + 1; k < b; k++) {
      if (free.has(k) || unitAt.has(k)) continue;
      const c = kids[k];
      if (c.nodeType === 8 || (c.nodeType === 3 && !/\S/.test(srcOf(c)))) continue;
      const fill = c.nodeType === 1 ? inlineFiller(c) : '';
      if (fill === 'hidden') { fixed.add(k); continue; }
      if (fill === 'blank') { spacers.add(k); continue; }
      return no('gap');
    }
    // 段落自己不是 flex／grid 容器（子項的先後是版面）；單位是行內系
    const cs = computed(el);
    if (cs && /flex|grid/.test(String(cs.display || ''))) return no('flex');
    let scanned = 0;
    for (const u of els) {
      const ucs = computed(u);
      if (ucs && isBlockDisplay(ucs.display)) return no('block');
      // 單位本身或裡面沒有搬動會有副作用的東西（內嵌框架、影音、表單控制項、可編輯區、自訂元素、shadow root）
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
    // 焦點不在任何單位裡（搬動會讓焦點跑掉）
    let ae = null;
    try { ae = docOf(el).activeElement; } catch (_) { ae = null; }
    for (let n = ae, hop = 0; n && n !== el && hop < 64; n = n.parentNode, hop++) {
      if (n.parentNode !== el) continue;
      if (els.indexOf(n) !== -1) return no('focus');
      break;
    }
    return { ok: true, box: el, kids, a, b, free, els, kinds, hosts, unitOf, fixed, spacers, tn: P.tn.map((t) => t.node), formula };
  }

  // webFormulaUnit 的輸入：單位 u 底下的文字節點（list＝P.tn 的序號）。script＝往上到 u（含）最近的 SUP／SUB：'sup'／'sub'，沒有是 false；
  // 節點前面有空白（P.tmpl 在它前面有 ' '）時字前面補一個空白——P.tn 的字頭尾的空白已經去掉，不補就分不出 mol⁻¹ 和「mol ⁻¹」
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
  // 可以 → 回主節點（譯文寫進去的文字節點，P.tn 的序號）；不行 → -1（照舊 nested）。以下全部成立才可以：
  // Google／PLaMo；沒有程式碼；沒有文字節點在 SUP／SUB 底下（腳註、10⁶）；沒有「沒字母但有數字」的節點（1.5×10<sup>6</sup>、CO<sub>2</sub>）；
  // PLaMo 時單位文字不超過 WEB_PLAMO_UNIT_MAX；單位裡沒有看得到、但不在 P.tn 的內容（translate="no"、aria-hidden、ruby、圖示、圖片）也沒有 <br>；
  // 內層連結最多 1 個、有的話它的字母要過半；主節點以外的節點所在的元素（往上到單位為止、不含包著主節點的）沒有自己的框。
  // 主節點：有內層連結 → 連結裡字母最多的節點；沒有 → 單位裡字母最多的節點（一樣多取先出現的）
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
    // 子樹掃描（有上限）：畫面上真的不畫的子樹（hidden 屬性、display:none、visibility:hidden）與不畫的元素略過——留在原位也看不到。
    // 看的是畫面，不是 hiddenReason：aria-hidden 只對讀屏藏、只給讀屏的字（sr-only）不在 P.tn，兩種都照「看得到但不在 P.tn」算、不合併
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
          if (content !== 'none' && content !== 'normal') return -1;   // CSS 畫的圖示、<q> 的引號（讀不到也算有）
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
    // 有內層連結（isLinkEl：有 href 的 <a>、按鈕）時只有「連結字母過半、主節點在連結裡」才合併：連結占少數的話主節點在連結外，
    // 連結的字會被清空、沒有可點的地方也沒有無障礙名稱 → 照舊 nested（Codex review 2）。沒有 href 的 <a>（錨點）不算連結
    if (link && linked * 2 <= total) return -1;
    const host = pick(link ? list.filter(inLink) : list);
    if (host === -1) return -1;
    // 清空之後會留下空框或色塊：主節點以外的節點所在的元素（往上到單位為止；包著主節點的不會清空、不看）不能有自己的框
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

  // 元素有自己的框：邊框（寬度＞0 且樣式不是 none／hidden）、不透明的背景色、背景圖、內距（判法同 inlineFiller）；樣式讀不到也算有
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

  // 合併單位的原文：和 webInlineEncode 同一種串法（節點照 tmpl 的空白接起來）再壓空白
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

  // 段落中間不帶任何要翻的字的元素，能不能留在行內重排的範圍裡（inlineEligible 的 gap 例外）：
  // 'hidden'＝計算後 display:none（整個不畫，搬動的元素跨過它畫面不變）；
  // 'blank'＝display 恰好是 inline、沒有子元素、裡面的字不是空的而且全是空白（含 &nbsp;）、::before／::after 沒有內容、
  //         不是搬動會有副作用的標籤或自訂元素、不可編輯、沒有 shadow root；
  // ''＝其他（<br>、圖片、用 CSS 畫的圖示、樣式讀不到的）→ 照舊算 gap
  function inlineFiller(c) {
    const cs = computed(c);
    if (!cs) return '';
    const d = String(cs.display || '').trim();
    const tag = tagOf(c);
    const touchy = (e, t) => WEB_INLINE_NO_MOVE.has(t) || t.indexOf('-') !== -1 || !!openRoot(e);
    if (touchy(c, tag)) return '';
    if (d === 'none') {
      // 藏著的也可能被挪到（左邊有節點被拉過去時它得跟著重插）：裡面有搬動會有副作用的元素（框架、影音、自訂元素）就不算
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
    if ((c.children || []).length) return '';
    const text = String(c.textContent || '');
    if (text === '' || /\S/.test(text)) return '';
    for (const which of ['::before', '::after']) {
      const content = pseudoContent(c, which);
      if (content !== 'none' && content !== 'normal') return '';
    }
    // 空白上畫了東西（填空題的底線 <u>&nbsp;&nbsp;</u>、背景色塊、邊框）：看得到，位置有意義 → 不算填充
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

  // 先算好再動手（不碰網頁）：q＝inlineEligible 的結果、r＝webInlineDecode 的結果。
  // 回 { target（段落元素的子節點最後的順序；{ make: i } 是要新建的文字節點）, writes（[既有的文字節點, 要寫的值]；null＝留原文）,
  //      make（要新建的文字節點的值）}；對不上回 null（一個節點都不動）。
  // 目標順序＝［頭側不動的節點］＋譯文由左到右的節點＋［用不到的直屬文字節點（寫成空字串）］＋［尾側不動的節點］；
  // 中間原有的註解留在原本的位置（第幾個還是第幾個）。標記外的每一段字都要有一個文字節點承載（只有一個空白的也是）：
  // 帶字的段依序用原有帶字的直屬文字節點、只有空白的段先用原有只有空白的，不夠才新建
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
    const { kids, a, b } = q;
    // 段落頭尾原有的空白（第一個／最後一個帶內容的子節點是文字節點時）照原樣留著
    const lead = kids[a].nodeType === 3 ? /^\s*/.exec(srcOf(kids[a]))[0] : '';
    const trail = kids[b].nodeType === 3 ? /\s*$/.exec(srcOf(kids[b]))[0] : '';
    if (lead) { if (flow[0].u === undefined) flow[0].s = lead + flow[0].s; else flow.unshift({ s: lead, node: null }); }
    if (trail) { const z = flow[flow.length - 1]; if (z.u === undefined) z.s += trail; else flow.push({ s: trail, node: null }); }
    const wordy = [];
    const blank = [];
    for (let k = a; k <= b; k++) if (kids[k].nodeType === 3) (q.free.has(k) ? wordy : blank).push(kids[k]);
    let wi = 0;
    let bi = 0;
    for (const x of flow) if (x.u === undefined && /\S/.test(x.s) && wi < wordy.length) x.node = wordy[wi++];
    for (const x of flow) {
      if (x.u !== undefined || /\S/.test(x.s)) continue;
      if (bi < blank.length) x.node = blank[bi++];
      else if (wi < wordy.length) x.node = wordy[wi++];
    }
    const writes = [];
    const make = [];
    const seq = [];
    for (const x of flow) {
      if (x.u !== undefined) { seq.push(q.els[x.u]); continue; }
      if (x.node) { writes.push([x.node, x.s]); seq.push(x.node); continue; }
      seq.push({ make: make.length });
      make.push(x.s);
    }
    for (; wi < wordy.length; wi++) { writes.push([wordy[wi], '']); seq.push(wordy[wi]); }
    for (; bi < blank.length; bi++) { writes.push([blank[bi], '']); seq.push(blank[bi]); }
    // 可翻單位：它唯一的文字節點寫譯文（和原文相同就不寫）；原樣單位不寫。
    // 合併的單位（裡面又夾格式，nestedHost）：主節點寫整個單位的譯文、其他每個文字節點（含只有標點的）寫成空字串；
    // 譯文和單位原文的串接相同（模型原樣回傳）→ 整個單位都不寫，斜體等格式不白白丟掉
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
    // 註解與不佔畫面的元素（q.fixed）留在原本的位置；只裝空白的行內元素（q.spacers）排到最後
    const fixed = q.fixed || new Set();
    const spacers = q.spacers || new Set();
    const mid = [];
    let si = 0;
    for (let k = a; k <= b; k++) {
      if (spacers.has(k)) continue;
      mid.push(kids[k].nodeType === 8 || fixed.has(k) ? kids[k] : seq[si++]);
    }
    while (si < seq.length) mid.push(seq[si++]);
    for (const k of spacers) mid.push(kids[k]);
    return { target: [...kids.slice(0, a), ...mid, ...kids.slice(b + 1)], writes, make };
  }

  // parent 的子節點排成 target 的順序（target＝目前全部的子節點＋還沒接上的新節點）。由左到右比對，位置不對的才搬，
  // 順序本來就相同 → 一次都不搬。還沒接上的新節點一律 insertBefore（moveBefore 對它會丟 HierarchyRequestError）；
  // 已經是子節點的用 moveBefore（有的話：搬動時保留動畫、焦點、內嵌框架的狀態），沒有這個方法或它失敗才 insertBefore。
  // 不移除任何節點。回搬動＋插入的次數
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

  // 行內重排的寫入（applyTranslation 在僅譯文模式、結果帶 flow 時走這裡）。r＝{ flow, units, text, inl }。
  // 寫入前重新確認資格並和送出時的單位對應（r.inl）比對：譯文在路上的期間網站可能插了圖片、改成 flex、焦點移到連結上——
  // 這些不改文字也不改文字節點，「文字與節點沒變」的檢查看不出來。任一不過 → 一個節點都不動，這一段改用現行格式。
  // 只做三件事：改文字節點的值、在段落元素底下新建文字節點、在同一個父元素裡搬動既有的子節點；不移除網站的任何節點。
  // 回 true＝有寫進頁面
  function writeInline(P, r) {
    restoreBox(P);   // 重套：先回到搬動前的順序
    const q = inlineEligible(P);
    const inl = r.inl;
    // 這個範圍上還有別的段落的搬動紀錄（外殼被網站搬到這一段來；或同一段的另一個句段搬過元素）：不蓋掉它。
    // 句段例外：譯文不用搬（不新建節點、目標順序和目前的子節點順序逐一相同）→ 只寫字，不排順序、不留也不刪紀錄
    const held = q.ok && ordered.has(q.box);
    let why = '';
    if (!q.ok) why = q.why;
    else if (held && !P.piece) why = 'busy';
    else if (!isObj(inl) || !sameList(q.els, inl.els) || !sameList(q.unitOf, inl.unitOf) || !sameList(q.tn, inl.tn)) why = 'changed';
    let plan = why ? null : planInline(P, q, r);
    if (plan && held && (plan.make.length || !sameList(plan.target, q.kids))) { why = 'busy'; plan = null; }
    if (!plan) { inlineRetreat(P, { stale: 1, why: why || 'plan' }); return false; }
    // 有節點被另一個還在表上的段落佔用 → 整段不寫（同 writeInPlace）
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
    const el = q.box;   // 搬動的範圍：段落元素，或它裡面唯一帶字的那層外殼
    const touch = plan.writes.map((w) => w[0]);
    const touched = new Set(touch);
    for (const node of P.wrote) if (!touched.has(node)) restoreNode(node, P);
    P.wrote = touch;
    const rec = { orig: q.kids.slice(), applied: [], made: [], P };
    let moved = 0;
    let wrote = 0;
    const pending = takeMo();   // 網站自己的變動先處理掉；之後到最後一次 takeMo 之間的紀錄都是這裡同步造成的
    if (pending.length) onMutations(pending);
    try {
      if (!held) { ordered.set(el, rec); P.box = el; }
      for (const [node, val] of plan.writes) {
        const o = owned.get(node);
        const orig = o ? o.orig : srcOf(node);
        if (val === null || val === orig) { if (o) restoreNode(node, o.P); continue; }
        selfWrites.delete(node);
        if (String(node.nodeValue || '') !== val) node.nodeValue = val;
        owned.set(node, { orig, written: val, P, hits: o ? o.hits : 0, t0: o ? o.t0 : 0 });
        wrote++;
      }
      for (const val of plan.make) {
        const t = docOf(el).createTextNode(val);   // 用段落所在的文件建（框架文件裡的段落）
        madeText.add(t);
        rec.made.push(t);
      }
      if (!held) {
        moved = arrange(el, plan.target.map((x) => (x.nodeType ? x : rec.made[x.make])));
        rec.applied = Array.from(el.childNodes);
      }
    } catch (e) {
      // 做到一半失敗：整個復原（拿掉已插入的新節點、既有節點放回原本的先後、寫過的字放回原文），這一段改用現行格式
      // （只寫字的那種沒有搬動、沒有新建節點：放回寫過的字就好，紀錄是別人的不動）
      takeMo();
      const back = held ? true : restoreOrder(el);
      if (!back) {
        giveUp(P);   // 連復原都失敗：這一段不再動
        diag('web-inline', { abort: 1, err: errName(e), undo: 0 });
        return false;
      }
      inlineRetreat(P, { abort: 1, err: errName(e) });
      return false;
    }
    takeMo();
    if (!held && !moved) ordered.delete(el);   // 順序沒變、也沒新建節點：和現行的原地換字一樣，不必記
    diag('web-inline', held ? { use: 1, units: q.els.length, moved: 0, made: 0, shared: 1 } : { use: 1, units: q.els.length, moved, made: rec.made.length });
    return wrote > 0 || moved > 0;
  }

  function errName(e) {
    return String(e && e.name ? e.name : 'Error').slice(0, 40);
  }

  // 這一段不用行內重排了（資格不符、譯文對不上、搬到一半失敗）：自己動過的全部放回，照現行格式重新排（對照表有就直接套）
  function inlineRetreat(P, data) {
    restoreOwned(P);
    P.noInline = true;
    diag('web-inline', data);
    P.state = 'idle';
    enqueue(P, P.urgent);
  }

  // 放回搬動前的順序（restoreOwned 最前面呼叫：顯示原文、切到雙語、重翻、段落被丟掉、整頁關閉都會走到）。
  // 腳本新建的文字節點拿掉；原有的節點照原本的先後放回（已不在的略過）；網站後來加進來的節點跟著它後面那個原有的節點走
  // （後面沒有原有節點的留在最後）。回 false＝放回時出錯
  function restoreOrder(el) {
    const rec = ordered.get(el);
    if (!rec) return true;
    ordered.delete(el);
    const pending = takeMo();
    if (pending.length) onMutations(pending);
    let ok = true;
    try {
      const made = new Set(rec.made);
      const orig = new Set(rec.orig);
      const lead = new Map();
      let group = [];
      for (const n of Array.from(el.childNodes || [])) {
        if (made.has(n)) continue;
        if (!orig.has(n)) { group.push(n); continue; }
        if (group.length) { lead.set(n, group); group = []; }
      }
      // 腳本自己建的，網站沒有它的參考；被網站連同兄弟搬到別的父元素的也拿掉（不然譯文片段留在頁面上）
      for (const n of rec.made) if (n.parentNode) n.parentNode.removeChild(n);
      const target = [];
      for (const n of rec.orig) {
        if (n.parentNode !== el) continue;
        const g = lead.get(n);
        if (g) for (const x of g) target.push(x);
        target.push(n);
      }
      for (const x of group) target.push(x);
      arrange(el, target);
    } catch (_) {
      ok = false;
    }
    takeMo();
    return ok;
  }

  // 搬過的順序被網站動掉一次：同一段在 WEB_FIGHT_WINDOW_MS 內第 WEB_FIGHT_MAX 次 → 這一段之後改用現行格式（照樣翻，只是不再搬）。
  // 計數另外存（inlineFights）：不寫 foughtEls、不呼叫 giveUp——那是「整段放棄不翻」
  function inlineTick(P) {
    const now = performance.now();
    let c = inlineFights.get(P.el);
    if (!c || now - c.t0 > WEB_FIGHT_WINDOW_MS) { c = { n: 0, t0: now }; inlineFights.set(P.el, c); }
    c.n++;
    if (c.n < WEB_FIGHT_MAX) return;
    P.noInline = 'fight';
    diag('web-inline', { fight: 1 });
  }

  // 段落目前的文字與結構（片段段落只讀它的節點；提示字段落讀 placeholder 屬性，沒有文字節點）
  function xOf(P) {
    if (P.ph) return { text: normalizeWebText(phSrc(P.el)), codeOnly: false, iconOnly: false, src: P.el, tnodes: [], tmpl: [] };
    return extractPara(P.el, P.prefix, P.ctx, P.frag ? P.nodes : null);
  }

  // node 是 anc 自己或在 anc 裡面（往上找到 stop 為止；跨 shadow root）
  function isWithin(node, anc, stop) {
    for (let n = node; n; n = upOf(n)) {
      if (n === anc) return true;
      if (n === stop) return false;
    }
    return false;
  }

  // 段落自己或最近祖先的 lang（沒有就 html[lang]）
  function langOf(el) {
    let n = el;
    while (n && n.nodeType === 1) {
      const l = attrOfEl(n, 'lang');
      if (l) return l;
      n = upOf(n);
    }
    return '';
  }

  // 對照表的鍵：帶標記的送法（marks）和純文字分開；帶位置類別（kind）的也各自分開（導覽的「ホーム」和內文的「ホーム」譯文可能不同）；
  // 帶標記的再加不可留空的格號（keep）：同樣的文字、網頁結構不同（哪幾格可以空不一樣）不共用
  // 逐節點的片段（frag：譯文可以是空的）和同樣的字當一般文字（不可空）也分開記
  // 行內重排（units）的再分開一種：同樣的字、不同的送法（譯文的形狀不同）不共用
  // title：送出（或套用）當下的頁面標題（正規化後；不帶標題時是空字串）。適用標題的短純文字（webTitleApplies）而且標題非空時，
  // 鍵多一段標題（和伺服器「快取分頁面存」一致：站內換頁後同一個短字不套上一頁的譯文）；其餘情況鍵逐字不變
  function memoKey(text, marks, kind, keep, frag, units, title) {
    const head = kind ? `${view().targetLang}\u0000K${kind}` : view().targetLang;
    if (units) return `${head}\u0000U\u0000${text}`;
    if (marks) return `${head}\u0000M${Array.isArray(keep) ? keep.join(',') : ''}\u0000${text}`;
    if (frag === true) return `${head}\u0000F\u0000${text}`;
    if (title && webTitleApplies({ text, kind })) return `${head}\u0000T${title}\u0000${text}`;
    return `${head}\u0000${text}`;
  }

  // 僅譯文模式＝原地換字
  function inPlace() { return view().displayMode === 'translation'; }

  // 逐節點送法實際會送出的文字節點（序號）：程式碼與自己就不用翻的（數字、符號、已是目標語言）不送
  function nodeSendIdx(P) {
    const lang = langOf(P.el);
    const idx = [];
    P.tn.forEach((t, i) => {
      if (t.code || webTextSkipReason(t.text, { minChars: 1, targetLang: view().targetLang, langHint: lang })) return;
      idx.push(i);
    });
    return idx;
  }

  // 僅譯文模式下這段翻不了：文字節點超過 WEB_MARK_MAX（帶標記的送法不收），而且逐節點要送的也超過（一批送不完）。
  // 文字節點多、但大多是引用編號的 [ ]、數字、上標這類不用送的（英文維基首段常見）→ 不算，改走新格式或逐節點（plans/yakuru-backlog-batch4.md）
  // 切得出句段的（pieceCuts）不算：照常排隊、送出前切開
  function tooManyNodes(P) {
    return inPlace() && P.tn.length > WEB_MARK_MAX && nodeSendIdx(P).length > WEB_MARK_MAX && !pieceCuts(P);
  }

  // ---- 句段（plans/yakuru-web-sentence-split.md）：僅譯文模式下文字節點超過 WEB_MARK_MAX、送出去會落到逐節點的區塊段落，
  // 在排隊那一刻照句尾切成幾段（片段段落，P.piece），各自走現行送法（新格式 → 舊格式 → 逐節點）----
  function pieceable(P) {
    return inPlace() && !P.frag && !P.prefix && !P.ph && !P.opt && P.tn.length > WEB_MARK_MAX;
  }

  // 各文字節點在第幾個直屬子節點（top）、是不是引用編號（cite：最近的 <sup> 祖先裡的字合起來過 webCiteMark）。
  // 回 { info, kids }；有節點走不到段落元素的直屬子節點、或先後對不上 → null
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

  // 這一段的切法（webSentencePieces）；不能切或切不出來 → null
  function pieceCuts(P, stat) {
    if (!pieceable(P)) return null;
    const pi = pieceInfo(P);
    return pi ? webSentencePieces(P.tn.map((t) => t.text), P.tmpl, pi.info, stat) : null;
  }

  // 這一段這一刻送出去會落到逐節點（整段新格式不合格、被伺服器退回過、整頁關掉新格式）→ 要切成句段
  function pieceWanted(P) {
    return pieceable(P) && !P.skip && byId.get(P.id) === P && formOf(P).kind === 'nodes';
  }

  // 把整段換成句段並排隊（urgent 沿用整段的）。回 false＝切不出來（整段照現行：逐節點；noInline 留著，不再試整段新格式）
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
    // 每段實際讀到的文字節點要和整段的那一塊逐一相同（不同就不切）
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

  // 丟掉這個段落元素的句段（譯文、搬動放回）；之後由呼叫端照一般流程登記整段
  function unpiece(el) {
    const g = pieceGroups.get(el);
    if (!g) return;
    pieceGroups.delete(el);
    for (const Q of g.ps) if (byId.get(Q.id) === Q) dropPara(Q);
  }

  // 重掃遇到已切成句段的段落元素：直屬子節點的成員與先後都沒變、句段都還在 → true（交給各句段自己的變動處理）。
  // 先後照 movedKids 讀：句段照譯文搬過元素、網站沒動 → 讀到的是搬動前的順序（腳本自己搬的不算改了順序）
  function piecesHold(el) {
    const g = pieceGroups.get(el);
    if (!g || !inPlace()) return false;
    for (const Q of g.ps) if (byId.get(Q.id) !== Q) return false;
    const now = (movedKids(el) || Array.from(el.childNodes || [])).filter((k) => !isOwnNode(k));
    return sameList(now, g.kids);
  }

  // 段落分類：重新擷取文字、決定要不要翻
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
    // 選項與提示字只在僅譯文模式翻；提示字：欄位之後變成不該碰的（改成密碼欄、名稱變敏感、標了不翻譯）就不翻
    if (!why && (P.ph || P.opt) && !inPlace()) why = 'form';
    if (!why && P.ph && (!phWanted(P.el) || phSkip(P.el) === 'no-translate')) why = 'form';
    if (!why && inEditor(P.el)) why = 'editable';   // 掃描之後才變成在編輯區裡（designMode、外層改成 contenteditable）
    P.skip = why || null;
  }

  // ctx＝{ scope, inSec }：挑到這段時的範圍資訊，之後每次重新取文字都用它（和挑段落同一套排除）。
  // c.frag：混合容器裡的純文字片段（P.el＝容器、鍵＝片段第一個節點、P.nodes＝片段的節點）。
  // tn／tmpl：段落的文字節點與排法（classify 時更新）；wrote：原地換字佔用的節點；ver：來源版本（作廢在途結果用）；
  // split：標記不合格過、改逐節點送；res：最後一次套用的譯文 { text, segs, inl? }（就地切換顯示方式用；inl＝行內重排的結果）；
  // noInline：這一段不用行內重排（true＝失敗過或資格不符，文字換了會再試；'fight'＝搬過的順序一再被網站動掉，不再試）；
  // ph：這一段是欄位的提示字（el＝欄位，沒有文字節點）；opt：這一段在哪個 <option> 裡（沒有就是 null）
  // tctx：翻好這段時用的頁面標題（正規化後，可能是空字串）；null＝這段不適用標題（或 Google、PLaMo、框架），不因標題變動重送
  function register(el, prefix, ctx, c) {
    const frag = !!(c && c.frag);
    const ph = !!(c && c.ph);
    const P = {
      id: `p${++seq}`, el, key: frag ? c.key : el, frag, nodes: frag ? c.nodes.slice() : null, prefix, ctx, text: '', tn: [], tmpl: [],
      skip: null, state: 'idle', urgent: false, trEl: null, wrote: [], ver: 0, split: false, noInline: false, res: null, batch: null,
      ph, opt: ph ? null : optionUp(el), tctx: null, piece: frag && !!c.piece,
    };
    paras.set(P.key, P);
    byId.set(P.id, P);
    // 不是區塊標籤的段落（按鈕、連結、行內片段、display 才是區塊的）：外層之後被收成一整段時要丟掉（選項、提示字不算）
    if (!ph && !P.opt && (frag || !(WEB_BLOCK_TAGS.has(tagOf(el)) || isFrameBody(el)))) ctlParas.add(P);
    classify(P);
    if (P.skip) P.state = 'skip';
    return P;
  }

  // 段落還在頁面上（片段：鍵節點還在原本的容器裡）
  function paraAlive(P) {
    return P.frag ? !!P.key && alive(P.key) && upOf(P.key) === P.el : alive(P.el);
  }

  // 交給可視範圍觀察。選項沒有自己的版面框（收合的下拉選單裡觀察不到）：改看它的 <select>，進入範圍時整個選單的選項一起排隊。
  // 回 false＝沒辦法觀察（呼叫端直接排隊）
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
    } catch (_) { /* 忽略 */ }
  }

  function dropPara(P) {
    removeTr(P);
    ioUnwatch(P);
    if (paras.get(P.key) === P) paras.delete(P.key);
    byId.delete(P.id);
    ctlParas.delete(P);
    P.state = 'gone';
  }

  // 外層區塊被收成一整段：底下先前單獨成段的按鈕、連結、行內片段丟掉（只翻一次；換過的字先放回原文）
  // 走外層段落自己的子樹找（段落不大），不逐一檢查所有行內段落
  function dropInnerButtons(outer) {
    if (outer.frag || outer.ph || !ctlParas.size) return;
    const stack = [...kidsOf(outer.el)];
    while (stack.length) {
      const n = stack.pop();
      const B = paras.get(n);
      if (B && B !== outer && ctlParas.has(B)) dropPara(B);
      if (n.nodeType === 1 && tagOf(n) !== 'IFRAME') { const kids = kidsOf(n); for (let i = 0; i < kids.length; i++) stack.push(kids[i]); }   // 框架裡的段落不算外層的
    }
  }

  // ---- 送什麼、對照表 ----
  // 這一段的位置類別（webKindOf）：整段夠短才看。從包住這段所有文字節點的最內層元素（<li><a>首頁</a></li> → a）往上到 body 之前，
  // 每層只讀標籤、role、class、aria-label、是不是 a[href]；這些只在這裡判斷，送出的只有類別字樣
  function kindOf(P) {
    if (P.ph) return 'label';   // 提示字一律是欄位說明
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

  // 各文字節點的譯文可不可以留空（true＝不可以）。可以留空的只有段落元素自己底下、而且是短虛詞片段的文字節點
  // （連結之間的 a、of the；webMayDrop）；行內元素（連結、粗體）裡的字、整句的字一定要有。
  // 送出的 keep（formOf）和套用前的驗證（resultOf）都用這一份
  function mustOf(P) {
    return P.tn.map((t) => upOf(t.node) !== P.el || !webMayDrop(t.text));
  }

  // 這一段這次要送的內容 { kind, items, esc?, idx? }：
  // - 'plain'：雙語、或只有一個文字節點 → 整段純文字（和以前一樣）
  // - 'marked'：僅譯文且有多個文字節點 → 每個節點一對標記、帶 marks
  // - 'nodes'：標記不合格過（P.split）或跳脫不了 → 逐節點各自送（程式碼、沒有字母、已是目標語言的節點不送，原樣留著）
  // 段落有位置類別（kindOf）時每一筆 item 都帶 kind（item 的 kind 是位置類別，和這裡回傳的送法 kind 無關）
  // marked 的 item 另帶 keep：不可留空的格號（1 起算；mustOf），伺服器照它驗、交給模型；plain、nodes 不帶
  // nodes 的 item 另帶 frag:true：這個節點的譯文可以留空（mustOf 的反面：段落直屬的短虛詞片段，而且有字母）——
  // 模型對「The」「of the」回空字串時伺服器不再整批判定格式錯誤；空的譯文照舊保留原文（resultOf），不從畫面拿掉字
  // - 'inline'：行內重排（inlineEligible 的條件都符合）→ 只標行內元素單位、帶 units；item 不帶 marks／keep／frag。
  //   有原樣單位（q.kinds 不是 'text' 的）時 item 另帶 asIs（1 起算的編號，和回傳的 keep 為真的位置相同）；沒有就不帶這個鍵
  //   回傳多 inl＝{ els, unitOf, tn }（送出時的單位對應，寫入前比對）。不符合或失敗過的照下面三種；noInl＝沒用行內重排的原因（診斷用）
  // marksOnly：這次不用行內重排（同一筆請求裡已有帶 marks 的段落）
  function formOf(P, marksOnly) {
    const pk = kindOf(P);
    const item = (it) => { if (pk) it.kind = pk; return it; };
    if (!inPlace() || P.tn.length <= 1) return { kind: 'plain', items: [item({ id: P.id, text: P.text })] };
    let noInl = 'mode';
    if (!P.split) {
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
            const f = { kind: 'inline', esc: ie.esc, keep, inl: { els: q.els, unitOf: q.unitOf, tn: q.tn }, items: [item(it)] };
            if (q.formula) f.formula = q.formula;   // 診斷用：公式樣當原樣的單位數
            return f;
          }
          noInl = ie ? 'long' : 'esc';
        }
      }
      // 文字節點超過 WEB_MARK_MAX：伺服器不收這麼多格，不送帶標記的、直接逐節點
      const enc = P.tn.length <= WEB_MARK_MAX ? webMarkEncode(P.tmpl, P.tn.map((t) => t.text)) : null;
      if (enc && enc.text.length <= WEB_ITEM_MAX_CHARS) {
        const keep = [];
        // 和 webMarkDecode 驗的同一個條件：原文沒有字母的格（[1]、數字、符號、空白）留空也算合格，不列進 keep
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

  // 對照表裡這個送法的譯文：plain／marked → 字串；nodes → 陣列（每個送出的節點一筆）；缺任何一筆 → null
  // 標題用現在的（webTitleNow；Google、PLaMo、框架裡是空字串）
  function memoOf(f) {
    const title = webTitleNow();
    if (f.kind === 'nodes') {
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

  // 譯文 → 套用的內容：plain → 字串；marked → { segs }（標記不合格 → null）；nodes → { segs }（沒送的節點保留原文）；
  // inline → { flow, units, text, inl }（webInlineDecode；不合格 → null）
  function resultOf(P, f, out) {
    if (f.kind === 'plain') return String(out);
    if (f.kind === 'inline') {
      const d = webInlineDecode(out, f.items[0].text, f.esc, f.keep);
      return d ? { flow: d.flow, units: d.units, text: d.text, inl: f.inl } : null;
    }
    const src = P.tn.map((t) => t.text);
    if (f.kind === 'marked') {
      // 伺服器已照 keep 驗過；這裡照現在的網頁結構再驗一次（舊版伺服器不認得 keep 也擋得住）
      const segs = webMarkDecode(out, src, f.esc, mustOf(P));
      // 程式碼那幾格要和原文一樣（壓過空白後）：被改寫（識別字被翻成中文）或別格的字被挪進來 → 當成標記不合格，
      // 改逐節點送（程式碼節點不送、原樣留著）。沒有字母的程式碼格（404）留空不算——那一格本來就允許空、寫入時照樣留原文
      if (segs && P.tn.some((t, i) => {
        if (!t.code) return false;
        const got = normalizeWebText(segs[i]);
        return got !== normalizeWebText(src[i]) && !(got === '' && !WEB_LETTER_RE.test(src[i]));
      })) return null;
      return segs ? { segs } : null;
    }
    const segs = src.slice();
    f.idx.forEach((i, k) => { const v = String(out[k]).trim(); if (v) segs[i] = v; });   // 空的譯文：保留原文
    return { segs };
  }

  function applyMemo(P) {
    const f = formOf(P);
    const out = memoOf(f);
    if (out === null) return false;
    const tr = resultOf(P, f, out);
    if (tr === null) return false;
    P.tctx = webTitleCtx(f.items, webTitleNow());   // 記下這段用的標題（之後標題變了就重送）
    applyTranslation(P, tr);   // 轉交中的暫時譯文（標題變了的重送）在這裡一起收掉、換成對照表的譯文
    return true;
  }

  // 段落變成在編輯區裡（inEditor）：這一段之後不翻、不送、不寫（在途的結果作廢）；頁面上的東西一個都不動（使用者可能正在編輯）
  function lockPara(P) {
    P.ver++;
    P.skip = 'editable';
    P.state = 'skip';
    diag('web-blank-frame', { locked: 1 });
  }

  // ---- 譯文套用與還原（設計第 6 節；僅譯文模式改成原地換字）----
  function insideMode(P) {
    // 連結自己是一段（混合容器裡的連結、flex 導覽列的項目）：譯文放在連結裡（保留點擊範圍）
    if (tagOf(P.el) === 'SLOT') return false;   // 放進 <slot> 裡的東西畫不出來（有內容放進來時）：譯文接在 slot 後面
    if (P.prefix || WEB_INSIDE_TAGS.has(tagOf(P.el)) || isLinkEl(P.el) || !P.el.parentNode || isFrameBody(P.el)) return true;
    const ps = computed(upOf(P.el));
    return !!(ps && /flex|grid/.test(String(ps.display || '')));
  }

  // 提示字的譯文：改 placeholder 屬性、記下 { orig, written }；譯文和原文相同就放回原文。回 true＝有寫進頁面
  function applyPlaceholder(P, text) {
    if (!inPlace()) { removeTr(P); return false; }   // 雙語模式不做（切換顯示方式時這種段落會被丟掉）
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

  // 套用譯文。tr：字串（整段譯文）或 { segs }（各文字節點的譯文）。
  // 僅譯文模式 → 原地換字（不插元素、不藏元素）；雙語 → 插入譯文元素（各節點的譯文依原本的空白接成一整段）。
  // 回 true＝有寫進頁面；譯文和原文相同時只標成完成回 false
  function applyTranslation(P, tr) {
    // 不變式：寫譯文前先收掉暫時顯示（含轉交中）的譯文（P.res 放回套用前的）。暫時顯示自己寫入前已先收回，這裡不會碰到它
    if (P.provisional) removeTr(P);
    // 寫入前再查一次：段落在等譯文的期間變成在編輯區裡（編輯器常在載入後才打開 designMode、或把外層改成 contenteditable）→ 不寫、這一段作廢
    if (inEditor(P.el)) { lockPara(P); return false; }
    if (P.ph) return applyPlaceholder(P, isObj(tr) ? '' : String(tr));
    const flow = isObj(tr) && Array.isArray(tr.flow) ? tr : null;   // 行內重排的結果 { flow, units, text, inl }
    const segs = !flow && isObj(tr) && Array.isArray(tr.segs) ? tr.segs : null;
    const text = flow ? String(flow.text) : segs ? webMarkJoin(P.tmpl, segs) : String(tr);
    if (inPlace()) {
      if (!segs && !flow && P.tn.length > 1) {
        // 多個文字節點卻只有整段譯文（雙語時翻的）：要逐節點的譯文 → 另送（對照表有就直接套）
        removeTr(P);
        P.ver++;
        if (tooManyNodes(P)) { P.skip = 'too-many-nodes'; P.state = 'skip'; return false; }
        P.state = 'idle';
        enqueue(P, false);
        return false;
      }
      // 寫入前再確認一次（修訂 1；對照表、切換顯示方式也走這裡）：段落目前的文字與各文字節點的字都和這份譯文對應的相同；
      // 節點換成同樣文字的新節點 → 改寫新節點；字不一樣 → 這份譯文不能用，照「文字變了」重排
      const x = xOf(P);
      if (x.text !== P.text || x.tnodes.length !== P.tn.length || x.tnodes.some((t, i) => t.text !== P.tn[i].text)) {
        retranslate(P);
        return false;
      }
      P.tn = x.tnodes;
      P.tmpl = x.tmpl;
      removeTrEl(P);
      if (flow) return writeInline(P, flow);   // 行內重排：照譯文的先後搬元素（資格不符就退回現行格式）
      P.res = { text, segs: segs || [text] };
      P.state = 'done';
      if (isSameWebTranslation(P.text, text)) { restoreOwned(P); return false; }
      return writeInPlace(P, segs || [text]);
    }
    restoreOwned(P);
    removeTrEl(P);
    // 雙語：行內重排的結果留著（切回僅譯文時不必重送）
    P.res = { text, segs: segs || (P.res && P.res.text === text ? P.res.segs : null), inl: flow || (!segs && P.res && P.res.text === text ? P.res.inl : undefined) };
    P.state = 'done';
    if (isSameWebTranslation(P.text, text)) return false;
    const v = view();
    // 樣式來源＝段落裡實際帶字的元素；在插入譯文前量
    const x = xOf(P);
    const src = x.src;
    const scs = computed(src);
    const inside = P.frag ? true : insideMode(P);
    const el = docOf(P.el).createElement(inside ? 'span' : 'div');   // 用段落所在的文件建（框架文件裡的段落）
    el.className = 'yakuru-tr';
    el.setAttribute('data-imt-tr', '1');
    el.setAttribute('lang', langTagFor(v.targetLang));
    if (v.targetLang === 'ja') el.style.setProperty('font-family', fontFamilyFor('ja'));
    el.textContent = text;   // 純文字：不解析任何 HTML
    // 段落元素有 open shadow root：畫出來的是 shadow root 的內容，附掛在裡面的譯文也要放進 shadow root
    const inner = openRoot(P.el) || P.el;
    if (P.frag) {
      // 行內片段：譯文接在片段最後一個節點後面（在容器裡、沿用容器的字色；不搬動網站的文字節點）
      const live = P.nodes.filter((k) => upOf(k) === P.el);
      const last = live[live.length - 1];
      const color = src !== P.el ? trColorFor(src, scs, P.el) : '';
      if (color) el.style.setProperty('color', color);
      if (last && last.parentNode) slotLike(el, last);
      (last && last.parentNode ? last.parentNode : inner).insertBefore(el, last ? last.nextSibling : null);
    } else if (!inside) {
      // 外掛式譯文是原文的兄弟、繼承父層樣式：沿用帶字元素的字級、粗細、行高；不帶字型（保留目標語言的字形回退）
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
      // 內嵌式譯文在段落裡、沿用段落的字色：帶字的元素不是段落自己時，照對比寫入它的字色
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
    styleRoot(el);   // 譯文落在 shadow root 裡：那個 root 要有自己的一份樣式（修訂 4）
    return true;
  }

  // 原地換字：P.tn 的每個節點寫成各自的譯文（頭尾空白照原文）；譯文和原文相同（或是空的，例如只有符號的節點）的節點
  // 放回原文、不佔用。有節點被另一個還在表上的段落佔用 → 整段不寫（段落記成失敗）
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
    if (P.opt) pinOption(P.opt, P);   // 換字前先釘住選項的送出值（讀的是還沒換字的值）
    let wrote = 0;
    // 各節點最後會顯示的字（沒譯文的是原文）：交界兩側都是中日文時，節點頭尾的詞間空白不留（webTightEdge）
    // 有字母的節點譯文是空的＝這個虛詞（a、of the）在譯文裡沒有對應的字（webMarkDecode 的 must 放行的）：清掉，不留原文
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
        const nx = near(i, 1);   // 前後都還有字、而且不是中文接中文，才留一個空白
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
    if (P.opt && !P.wrote.some((n) => owned.has(n))) unpinOption(P.opt, P);   // 一個字都沒換：不留釘子
    return wrote > 0;
  }

  // 放回一個節點的原文：目前值仍是我們寫的才放回（網站改寫過的保留網站的值）；不再佔用。P 給了就只放 P 佔用的
  function restoreNode(node, P) {
    const r = owned.get(node);
    if (!r || (P && r.P !== P)) return;
    owned.delete(node);
    if (String(node.nodeValue || '') !== r.written) return;
    selfWrites.set(node, r.orig);
    try { node.nodeValue = r.orig; } catch (_) { /* 忽略 */ }
  }

  // 這一段搬過的那一層（段落元素或外殼）放回原本的順序；紀錄是別的段落的（外殼被網站搬走後別段用了它）不動
  function restoreBox(P) {
    const box = P.box || P.el;
    P.box = null;
    const rec = ordered.get(box);
    return rec && rec.P === P ? restoreOrder(box) : true;
  }

  function restoreOwned(P) {
    restoreBox(P);   // 行內重排搬過的元素先放回原本的順序
    for (const n of P.wrote) restoreNode(n, P);
    P.wrote = [];
    if (P.opt) unpinOption(P.opt, P);
    if (P.ph) restorePh(P.el);
  }

  function removeTrEl(P) {
    if (!P.trEl) return;
    try { P.trEl.remove(); } catch (_) { /* 忽略 */ }
    P.trEl = null;
  }

  // 拿掉這一段在頁面上的譯文（雙語的譯文元素、原地換的字）；暫時顯示的譯文一起作廢（P.res 放回套用前的）
  function removeTr(P) {
    removeTrEl(P);
    restoreOwned(P);
    if (P.provisional) { P.res = P.provisional.res; P.provisional = null; }
  }

  // 連結（a[href]）或按鈕
  function isLinkEl(n) {
    const tag = tagOf(n);
    return tag === 'BUTTON' || (tag === 'A' && attrOfEl(n, 'href') !== null);
  }

  // 雙語譯文的字色：看 src 往上到 host 之前有沒有自己的背景；回要寫的字色，''＝沿用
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

  // 譯文位置的實際底色：往上找到完全不透明的一層再依 alpha 疊色；有背景圖或讀不懂回 null。
  // web-fixes2（步驟 8／修訂 6）：ref（帶字的元素）底下有定位、蓋住整個文字框的 <img>／<video>（含 <picture> 裡的）時也回 null
  // （讀不到底色 → 照原文字色，原文字色本來就是網站對那張圖配好的）
  function backdropOf(el, ref) {
    const layers = [];
    let base = [255, 255, 255];
    const isPos = (cs) => !!cs && /^(absolute|fixed)$/.test(String(cs.position || ''));
    let path = null;
    let textPos = false;   // 文字這一側（ref 到 path）有沒有定位的元素（文字疊在兄弟上面）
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

  // n 底下（不含文字那一支 path）有沒有蓋住 ref 整個文字框的 img／video：要定位（它或它到 n 之間的祖先是 absolute／fixed），
  // 或文字那一側是定位的（疊在圖上）。只往下看 3 層、每層前 20 個，不掃整棵樹
  function mediaUnder(n, path, ref, textPos) {
    if (docOf(n) !== docOf(ref)) return false;   // 往上穿過了框架邊界：兩份文件的座標不能直接比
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

  // 還原時把頁面上所有自己留下的東西清乾淨（含不在段落表裡的漏網之魚）：換過的字放回原文（目前值還是我們寫的才放）、
  // 譯文元素拿掉
  function sweepPage() {
    let removed = 0;
    for (const el of [...ordered.keys()]) restoreOrder(el);   // 行內重排搬過的順序（漏網的）
    for (const [node, r] of [...owned]) {
      owned.delete(node);
      if (String(node.nodeValue || '') === r.written) { try { node.nodeValue = r.orig; } catch (_) { /* 忽略 */ } }
    }
    try {
      for (const el of Array.from(doc.querySelectorAll('[data-imt-tr]'))) { el.remove(); removed++; }
    } catch (_) { /* 忽略 */ }
    const st = doc.getElementById(WEB_STYLE_ID);
    if (st) st.remove();
    // shadow root 裡的（主文件的查詢進不去）：放過樣式的 root 就是插過譯文的 root
    for (const [sr, rst] of [...rootStyles]) {
      try {
        for (const el of Array.from(sr.querySelectorAll('[data-imt-tr]'))) { el.remove(); removed++; }
        rst.remove();
      } catch (_) { /* 忽略 */ }
    }
    rootStyles.clear();
    // 沒有網址的同源框架文件（主文件的查詢進不去）：收進來的每一份都清（僅譯文模式沒放樣式，不在 rootStyles 裡）
    for (const rec of frameDocs.values()) {
      try {
        for (const el of Array.from(rec.doc.querySelectorAll('[data-imt-tr]'))) { el.remove(); removed++; }
        for (const st of Array.from(rec.doc.querySelectorAll(`#${WEB_STYLE_ID}`))) st.remove();
      } catch (_) { /* 忽略 */ }
    }
    // 選項釘上去的 value
    for (const opt of [...pins.keys()]) unpinOption(opt, null);
    return removed;
  }

  // ---- 排程（設計第 5 節）----
  function inViewport(rect) {
    const h = finiteOr(win.innerHeight, 0);
    return !!rect && h > 0 && rect.top < h && rect.bottom > 0;
  }

  // 可視範圍觀察回報的位置是元素所在那份文件的座標：框架文件裡的元素要加上框架元素在主視窗裡的位置，才能跟主視窗的高度比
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
    if (pieceWanted(P) && splitPara(P, urgent)) return;   // 會落到逐節點的長段落：切成句段各自排隊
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
      if (pieceWanted(P) && splitPara(P, P.urgent)) continue;   // 排隊之後才變成要逐節點的（整頁關掉新格式）
      if (applyMemo(P)) continue;
      // 字數、筆數、標記數照實際送法算（僅譯文的帶標記段較長；逐節點退路一段送多筆）
      const f = formOf(P);
      items.push({ id: P.id, chars: f.items.reduce((n, it) => n + it.text.length, 0), n: f.items.length,
        marks: f.items.reduce((n, it) => n + (it.marks || 0), 0), units: f.items.reduce((n, it) => n + (it.units || 0), 0), urgent: P.urgent });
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

  // 送出前或重試到期時段落不在頁面上：改回閒置並重新交給可視範圍觀察（放回來會再排隊；沒放回由變動清理拿掉）
  function parkDetached(P) {
    if (P.provisional) removeTr(P);   // 轉交中的暫時譯文一起收掉（放回來會重新排隊）
    P.state = 'idle';
    P.batch = null;
    if (io && !P.frag) {
      try { ioUnwatch(P); ioWatch(P); } catch (_) { /* 忽略 */ }
    }
  }

  function pump() {
    if (state !== 'on' || halted) { refreshBall(); return; }
    while (batchQueue.length && inflight.size < inflightLimit()) {
      if (budget.paused()) {
        // 暫停可能很久：失敗請求轉交下來的未驗證譯文（排隊中、等重試中）先收回（不能看起來像翻完的）
        // 標題重送的（keep）回到完成、保留原本的譯文
        for (const Q of paras.values()) if (Q.provisional && Q.provisional.rec === null) dropProvisional(Q);
        if (!pausedNotified) {
          pausedNotified = true;
          diag('web-budget', { paused: true, used: budget.used(), waiting: batchQueue.length });
          showBubble('webBudgetPaused');
          frameNote('paused', '');   // 框架：停在已翻的部分，回報給最上層
        }
        break;
      }
      const b = batchQueue.shift();
      // 送出前再確認還在頁面上（同重試計時器的條件）
      const ps = [];
      for (const id of b.ids) {
        const P = byId.get(id);
        if (!P || P.state !== 'queued') continue;
        if (!paraAlive(P)) { parkDetached(P); continue; }
        // 排隊之後才變成在編輯區裡（掃到時還不是）：使用者的草稿不送出去
        if (inEditor(P.el)) { lockPara(P); continue; }
        // 段落裡的子元素排隊之後才變成不該送的（改成 contenteditable：不在觀察的屬性裡，段落不會重新取文字）：
        // 送出前照現在的頁面重新取一次，和排隊時記的不一樣就不送這一份，照「文字變了」重排（重新取的文字不含編輯區）
        if (xOf(P).text !== P.text) { P.state = 'idle'; retranslate(P); continue; }
        ps.push(P);
      }
      if (ps.length) sendBatch(ps, b.urgent, b.attempt || 0);   // 重試放回來的批帶著已重試次數
    }
    refreshBall();
  }

  // rec.sent：每段送出時的快照 { P, f（送法）, at（在 items 裡的起點）, ver, mode, text, nodes（文字節點）, segs（各節點原文）}，
  // 回來時套用前逐項比對（修訂 1）
  function sendBatch(ps, urgent, attempt) {
    ensureSender();
    const items = [];
    const sent = [];
    const live = [];
    // 同一筆請求不可同時有帶 marks 與帶 units 的段落（伺服器回 400）。分批時已經分開；送出前網頁變了、重試的批才可能混到
    // → 這一筆裡本來要用行內重排的改用現行格式
    let forms = ps.map((P) => formOf(P));
    if (forms.some((f) => f.kind === 'marked') && forms.some((f) => f.kind === 'inline')) forms = ps.map((P, i) => (forms[i].kind === 'inline' ? formOf(P, true) : forms[i]));
    const inl = { send: 0, units: 0, skip: {} };   // 診斷：用了行內重排的段數、單位數；沒用的原因（只有分類字樣與數量）；formula＝公式樣當原樣的單位數（有才帶）
    // 頁面標題：送出這一刻的值（網站的程式晚設、站內換頁都以這一刻為準；重試、拆批重送會重新呼叫這裡、重新取）。
    // 只有最上層頁、網頁模型不是 Google／PLaMo 時才帶（webTitleActive）
    const titleOn = webTitleActive();
    const pageTitle = titleOn ? webTitleNow() : '';
    for (let pi = 0; pi < ps.length; pi++) {
      const P = ps[pi];
      const f = forms[pi];
      if (!f.items.length) { applyTranslation(P, resultOf(P, f, [])); continue; }   // 逐節點卻沒有要送的節點：原樣即完成
      if (f.kind === 'inline') {
        inl.send++;
        inl.units += f.items[0].units;
        if (f.formula) inl.formula = (inl.formula || 0) + f.formula;   // 0 時不帶這個欄位（Google、Claude 的診斷不變）
      }
      else if (f.noInl && f.noInl !== 'mode') inl.skip[f.noInl] = (inl.skip[f.noInl] || 0) + 1;
      // titled：這一段送出的 items 裡有適用標題的（逐節點送法一段多筆，有一筆就算）；標題沒有作用時一律 false
      sent.push({ P, f, at: items.length, ver: P.ver, mode: view().displayMode, text: P.text, nodes: P.tn.map((t) => t.node), segs: P.tn.map((t) => t.text),
        titled: titleOn && f.items.some(webTitleApplies) });
      for (const it of f.items) {
        // keep：只有格號；units：只有單位數（行內重排）；asIs：只有原樣單位的編號（有才帶）
        const o = it.units ? { id: it.id, text: it.text, units: it.units } : it.marks ? { id: it.id, text: it.text, marks: it.marks, keep: it.keep } : { id: it.id, text: it.text };
        if (it.units && Array.isArray(it.asIs) && it.asIs.length) o.asIs = it.asIs.slice();
        if (it.kind) o.kind = it.kind;   // 位置類別：只有這個字樣（nav｜button｜label｜heading）
        if (it.frag === true && !it.marks) o.frag = true;   // 可以留空的片段：只有這個記號（逐節點才有；帶標記的不帶）
        items.push(o);
      }
      live.push(P);
    }
    if (!items.length) return;
    if (inl.send || Object.keys(inl.skip).length) diag('web-inline', inl);
    const chars = items.reduce((n, it) => n + it.text.length, 0);
    // pageTitle／titleOn：送出時的標題（對照表記在它底下、段落記成 P.tctx）；titleRound：送出時已重送過幾輪（在途期間又觸發一輪 → 回來後補排）
    // model／engine：送出時設定的模型與實際引擎（回來時對引擎世代；見 noteBatchEngine）
    const rec = { gen, ps: live, sent, items, urgent, attempt, chars, t0: performance.now(), handle: null, pageTitle, titleOn, titleRound: titleRounds,
      model: view().webpageModel, engine: webEngine() };
    for (const P of live) {
      P.state = 'sending';
      P.batch = rec;
      // 轉交中的暫時譯文（上一筆失敗、這段再送）：改歸這一筆；attempt -1 → 這一筆任何一次嘗試寫到這段就換掉
      if (P.provisional && P.provisional.rec === null) { P.provisional.rec = rec; P.provisional.attempt = -1; }
      ioUnwatch(P);
    }
    inflight.add(rec);
    // 每頁用量只算第一次翻的字：標題變了的重送（keep）是同一段字換背景重翻，不算進去（不會因此暫停、跳「這頁翻了很多」的提示）
    budget.add(sent.reduce((n, s) => (s.P.provisional && s.P.provisional.keep ? n : n + s.f.items.reduce((m, it) => m + it.text.length, 0)), 0));
    frameNote();   // 框架：累計字數記進狀態（同一個序號換了文件也接著算）
    // 只送段落（文字、標記數或單位數、不可留空的格號、原樣單位的編號、位置類別、可留空的記號）與目標語言，最上層頁另送分頁標題
    //（pageTitle，Claude 引擎的短段落用來判斷主題；空的不帶這個鍵）；不送網址、class 或屬性的內容
    const body = { items, targetLang: view().targetLang };
    if (pageTitle) body.pageTitle = pageTitle;
    // 診斷只記長度、不記內容（這一頁第一次送、或長度變了才記）
    if (titleOn && pageTitle.length !== titleDiagLen) { titleDiagLen = pageTitle.length; diag('web-title', { len: pageTitle.length }); }
    rec.handle = sender.send(body, { urgent, onProgress: g((p) => onBatchProgress(rec, p), 'web-batch-progress') });
    rec.handle.promise.then(g((res) => onBatchDone(rec, res), 'web-batch-done'), g((err) => onBatchFail(rec, err), 'web-batch-fail'));
  }

  // 翻好一段先顯示（伺服器的部分結果）：只做整段送的（plain、marked）；逐節點、提示字等最終結果。
  // 暫時顯示的段落狀態維持 'sending'、P.batch 不變、記 P.provisional = { rec, attempt, res（套用前的 P.res）}；
  // 不進對照表、不延長連續翻譯。換頁、還原、切換顯示方式、這一筆停止／略過／中止 → 收回（retractProvisional）；
  // 這一筆失敗但段落還會再送（重試、退避、拆批）→ 轉交給下一筆（carryBatch，A7b），下一筆寫到這段才換掉。
  // 伺服器重寫（換了嘗試）：上一次的先留著，新的嘗試寫出同一段才換掉（使用者選的：不閃回原文）
  function onBatchProgress(rec, p) {
    if (rec.gen !== gen || state !== 'on' || !inflight.has(rec)) return;
    const texts = new Map(p.items.map((it) => [it.id, it.text]));
    for (const s of rec.sent) {
      const P = s.P;
      if (s.f.kind === 'nodes' || s.f.kind === 'inline' || P.ph) continue;   // 行內重排：整段合格才回，只走最終結果
      // 標題變了的重送（keep）：畫面上本來就有一份完整的譯文，不拿部分結果換掉它（失敗時才能原樣保留），只等最終結果
      if (P.provisional && P.provisional.keep) continue;
      const prov = P.provisional && P.provisional.rec === rec ? P.provisional : null;
      if ((prov && prov.attempt === p.attempt) || byId.get(P.id) !== P || P.batch !== rec || P.state !== 'sending') continue;   // 同一嘗試只增不改
      const text = texts.get(s.f.items[0].id);
      if (text === undefined) continue;   // 新的嘗試還沒寫到這段：上一次的留著
      // 和 onBatchDone 寫入前同樣的核對：顯示方式、來源版本、段落還在、文字與文字節點都和送出時相同
      if (s.mode !== view().displayMode || s.ver !== P.ver || !paraAlive(P)) continue;
      const tr = resultOf(P, s.f, text);   // 只用送出時記下的原文，不讀頁面
      if (tr === null) continue;
      // 上一次嘗試的先拿掉再讀頁面（原地換字時頁面上是上一次的譯文）；接著寫這一次的，同一個同步流程，畫面不會閃
      if (prov) retractProvisional(P);
      const x = xOf(P);
      if (x.text !== s.text || !sameNodes(x.tnodes, s.nodes)) continue;
      const res = P.res;
      applyTranslation(P, tr);
      if (P.state !== 'done') { removeTr(P); P.res = res; P.state = 'sending'; continue; }   // 沒寫成（例如節點被別段佔用）：等最終結果
      P.state = 'sending';
      P.provisional = { rec, attempt: p.attempt, res };
    }
  }

  // 收回暫時顯示的譯文：恢復成送出前的樣子（狀態不動，還在等這一批）
  function retractProvisional(P) {
    if (P.provisional) removeTr(P);
  }

  // 標題變了的重送（P.provisional.keep）沒有成功：畫面上那份譯文原本就是翻好的，不收掉——放下暫時狀態、回到「完成」，
  // 顯示的仍是原本那份（P.res、P.tctx 都沒動：之後標題再變仍會再試，照舊受每頁輪數上限）
  function keepBack(P) {
    P.provisional = null;
    P.batch = null;
    P.state = 'done';
  }

  // 失敗、停止、中止、每頁用量暫停時收回轉交的暫時譯文：標題重送的（keep）保留原本的譯文，其餘照舊收掉
  function dropProvisional(P) {
    if (!P.provisional) return;
    if (P.provisional.keep) keepBack(P);
    else retractProvisional(P);
  }

  // 收回這一筆請求暫時顯示的所有段落
  function retractBatch(rec) {
    for (const P of rec.ps) if (P.provisional && P.provisional.rec === rec) dropProvisional(P);
  }

  // 這一筆失敗、段落之後一定會再送（重試、退避、拆批）：暫時顯示的譯文留在畫面上「轉交」給下一筆（rec 設成 null），
  // 下一筆寫到這段才換掉（使用者選的：不閃回原文）。停止、略過、中止、mismatch 照舊收回
  function carryBatch(rec) {
    for (const P of rec.ps) if (P.provisional && P.provisional.rec === rec) P.provisional.rec = null;
  }

  // 結果記進對照表（還原後保留，再點立即重現）：退回原文的（fallback）不記；帶標記的要標記合格才記
  function remember(rec, out) {
    for (const s of rec.sent) {
      s.f.items.forEach((it, k) => {
        const o = out[s.at + k];
        if (!o || o.fallback) return;
        if (it.marks && !webMarkDecode(o.text, s.segs, s.f.esc, [])) return;   // 哪幾段不能空：套用時照段落再驗（resultOf）
        // 行內重排：要有 inline:true（沒有＝不認得 units 的舊伺服器當純文字翻的）而且解得開才記
        if (it.units && (o.inline !== true || !webInlineDecode(o.text, it.text, s.f.esc))) return;
        // 標題用送出時的（回應回來時頁面可能已經換了）
        memo.set(memoKey(it.text, it.marks, it.kind, it.keep, it.frag, it.units, rec.pageTitle), o.text);
      });
    }
  }

  // 文字節點的身分與順序都和送出時一樣
  function sameNodes(tn, nodes) {
    return tn.length === nodes.length && tn.every((t, i) => t.node === nodes[i]);
  }

  function onBatchDone(rec, res) {
    inflight.delete(rec);
    const out = matchWebItems(rec.items, res && res.items);
    // 實際引擎（回應的 fallback）和目前世代不同 → 換世代、清對照表；之後只有和目前世代相同的結果才記（舊世代晚到的不記）
    const fb = fallbackEngineOf(res);
    noteBatchEngine(rec, fb);
    const sameGen = rec.model === memoModel && (memoEngine === undefined || (fb || rec.model) === memoEngine);
    if (out && sameGen) remember(rec, out);
    if (rec.gen !== gen || state !== 'on') return;   // 還原或換頁之後才回來：只留在對照表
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
    // 行內重排整頁關掉的兩種情況：伺服器說不收（noInline：PLaMo／Google 引擎、設定關著）；
    // 帶 units 送出的段落回來既不是 fallback 也沒有 inline:true＝不認得 units 的舊伺服器（當純文字翻了，這份結果不能用）
    if (res && res.noInline === true) setInlineOff('server');
    else if (rec.sent.some((s) => s.f.kind === 'inline' && !out[s.at].fallback && out[s.at].inline !== true)) setInlineOff('old-server');
    for (const s of rec.sent) {
      const P = s.P;
      // 暫時顯示的先收回：成功的那段下面立刻寫最終譯文（同一個同步流程，畫面不會閃）。
      // 標題重送的（keep）不先收：寫入時 applyTranslation 會收掉；沒寫成的在迴圈後回到完成、保留原本的譯文
      if (P.provisional && P.provisional.rec === rec && !P.provisional.keep) retractProvisional(P);
      if (byId.get(P.id) !== P || P.batch !== rec || P.state !== 'sending') { stale++; continue; }
      P.batch = null;
      const outs = out.slice(s.at, s.at + s.f.items.length);
      // 套用前逐項確認：顯示方式、來源版本沒變；段落還在；文字與文字節點（身分、順序）和送出時相同。任一不符 → 丟棄、重新排程
      if (s.mode !== view().displayMode || s.ver !== P.ver) { stale++; P.state = 'idle'; retranslate(P); continue; }
      if (!paraAlive(P)) { dropPara(P); stale++; continue; }
      const x = xOf(P);
      if (x.text !== s.text || !sameNodes(x.tnodes, s.nodes)) { stale++; P.state = 'idle'; retranslate(P); continue; }
      P.tctx = s.titled ? rec.pageTitle : null;   // 這段用的標題（送出時沒有標題就是 ''：標題後來出現也算變了）
      if (s.f.kind === 'inline') {
        // 退回（伺服器補翻後仍不合格、或不收）、沒有 inline 記號、解不開 → 這一段改用現行格式重送（再不行才逐節點）
        const tr = outs[0].fallback || outs[0].inline !== true ? null : resultOf(P, s.f, outs[0].text);
        if (!tr) { inlineFail++; if (!inlineOff) P.noInline = true; P.state = 'idle'; enqueue(P, P.urgent); continue; }
        if (applyTranslation(P, tr)) written++;
        continue;
      }
      if (s.f.kind === 'marked') {
        const tr = outs[0].fallback ? null : resultOf(P, s.f, outs[0].text);
        // 標記不合格（或伺服器退回）：改成逐節點各自翻、重試一次（修訂 3）
        if (!tr) { markFail++; P.split = true; P.state = 'idle'; enqueue(P, P.urgent); continue; }
        if (applyTranslation(P, tr)) written++;
        continue;
      }
      // 沒翻成（fallback）：不當完成、不寫（逐節點退路也失敗 → 保留原文）
      if (outs.some((o) => o.fallback)) { if (s.f.kind === 'nodes') nodesFail++; P.state = 'failed'; continue; }
      const tr = resultOf(P, s.f, s.f.kind === 'nodes' ? outs.map((o) => o.text) : outs[0].text);
      if (applyTranslation(P, tr)) written++;   // 譯文和原文相同：標成完成、不算寫入
    }
    // 標題重送沒寫成（伺服器退回 fallback 等）：保留原本的譯文、回到完成（文字變了、不在頁面上的已經由 retranslate／dropPara 收掉）
    for (const s of rec.sent) if (s.P.provisional && s.P.provisional.keep && s.P.provisional.rec === rec) keepBack(s.P);
    // 這一批在途期間標題變了、已經觸發過一輪重送：用舊標題翻的那幾段寫完後照同樣規則再排一次（算在觸發它的那一輪）
    if (rec.titleOn && titleRounds > rec.titleRound && !titleCapped && titleSeen !== rec.pageTitle) {
      for (const s of rec.sent) if (s.titled) titleResendIfStale(s.P, titleSeen);
    }
    extendActiveSite();
    diag('web-batch', { ok: true, items: rec.items.length, written, stale, chars: rec.chars, ms: Math.round(performance.now() - rec.t0), via: res && res.via, cached: !!(res && res.cached === true) });
    if (markFail || nodesFail) diag('web-mark', { fail: markFail, nodesFail });
    if (inlineFail) diag('web-inline', { fail: inlineFail });
    pump();
  }

  // 這一頁之後不用行內重排（已送出的段落各自在 onBatchDone 改用現行格式重送）；記一筆原因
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
      retractBatch(rec);
      halt(webStopReasonOf(e) || 'unreachable', parts);
      return;
    }
    let delay = null;
    if (cls === 'retry' && rec.attempt < WEB_RETRY_MAX) delay = RETRY_DELAY_MS;
    else if (cls === 'backoff') delay = backoffDelay(rec.attempt + 1, Math.random);
    if (delay !== null) {
      carryBatch(rec);   // 等重試期間先顯示的譯文留著
      diag('web-batch', { ok: false, items: rec.items.length, kind: parts.kind, status: parts.status, code: parts.code, action: cls, delayMs: delay });
      const myGen = gen;
      for (const P of rec.ps) if (P.batch === rec) P.state = 'waiting';
      const h = setTimeout(g(() => {
        retryTimers.delete(h);
        if (myGen !== gen || state !== 'on' || halted) return;
        // 到期那一刻不在頁面上的段落：和 pump 一樣改回閒置（放回後是一次新的排隊）
        const ps = [];
        for (const P of rec.ps) {
          if (P.batch !== rec || P.state !== 'waiting') continue;
          if (!paraAlive(P)) { parkDetached(P); continue; }
          ps.push(P);
        }
        for (const P of ps) { P.state = 'queued'; P.batch = null; }
        // 到期的重試放回排程器最前面（保留已重試次數），由 pump 統一看在飛上限與每頁用量上限
        if (ps.length) {
          const chars = ps.reduce((n, P) => n + P.text.length, 0);
          batchQueue.unshift({ ids: ps.map((P) => P.id), chars, urgent: rec.urgent, attempt: rec.attempt + 1 });
        }
        pump();
      }, 'web-retry'), delay);
      retryTimers.add(h);
      refreshBall();
      return;
    }
    // 以段落數判斷（逐節點退路的一段送多筆，拆了還是同一批：不拆，免得一直重送）
    if (shouldSplitWebBatch(e, rec.sent.length)) {
      // 整批不是 JSON：先確認沒換頁，再拆成單段放回最前面（由 pump 看在飛與用量上限）
      if (checkNav()) return;
      // 先顯示的譯文留著轉交給單段重送。xOf 略過自己插的譯文元素、原地換的字經 srcOf 讀回原文，下面的「內容已變」判斷不受影響；
      // 內容變了走 retranslate、不在頁面上走 parkDetached、對照表命中走 applyTranslation，都會先收掉轉交的譯文
      carryBatch(rec);
      const singles = [];
      for (const s of rec.sent) {
        const P = s.P;
        if (P.batch !== rec || P.state !== 'sending') continue;
        P.batch = null;
        if (!paraAlive(P)) { parkDetached(P); continue; }
        // 送出中被網頁改了文字：照「內容已變」重翻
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
    failBatch(rec, 'error', true);   // 收回暫時顯示的
    pump();
  }

  // 停止（設計「失敗情境表」）：保留已完成的譯文，不再送；再點一下＝還原
  function halt(reason, parts) {
    halted = reason;
    abortInflight();
    for (const P of paras.values()) if (P.provisional) dropProvisional(P);   // 等重試、排隊中的轉交譯文（不在任何在途請求裡；標題重送的保留原本的譯文）
    clearQueues();
    disconnectObservers();
    unlistenAll(activeListeners);   // 停到使用者再點為止：換頁也不自己重新開始
    diag('web-stop', { reason, status: parts ? parts.status : 0, code: parts ? parts.code : '' });
    sessEnd();
    frameNote('halted', String(reason || ''));
    showBubble(webStopMessageKey(reason) || 'serverDown');
    refreshBall();
  }

  function abortInflight() {
    for (const rec of [...inflight]) {
      inflight.delete(rec);
      retractBatch(rec);
      for (const P of rec.ps) if (P.batch === rec) { P.batch = null; if (P.state === 'sending') P.state = 'idle'; }
      try { if (rec.handle) rec.handle.abort(); } catch (_) { /* 忽略 */ }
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
    if (io) { try { io.disconnect(); } catch (_) { /* 忽略 */ } io = null; }
    if (mo) { try { mo.disconnect(); } catch (_) { /* 忽略 */ } mo = null; }
    if (tmo) { try { tmo.disconnect(); } catch (_) { /* 忽略 */ } tmo = null; }
    if (titleTimer !== null) { clearTimeout(titleTimer); titleTimer = null; }
    if (mutTimer !== null) { clearTimeout(mutTimer); mutTimer = null; }
    changedNodes.clear();
    changedParas.clear();
    addedRoots.clear();
    removedFrom.clear();
    hiddenSeen.clear();
    selWatch.clear();
    lateHosts.clear();
    seenRoots = new WeakSet();   // shadow root 的觀察跟著同一個觀察器一起解除了
    unlistenAll(rootListeners);  // 各 root 的 slotchange 監聽也是
    rootListenMax = WEB_ROOT_LISTEN_MIN;
    slotSeen = new WeakMap();
    slotHosts.clear();
    slotDirty.clear();
    revealDue = false;
    pageHidden = false;
    ballCheck = false;
    // 沒有網址的同源框架：候選名單清掉、load 監聽全部解除；框架文件的觀察跟著同一個觀察器一起解除了。
    // 收進來的紀錄（frameDocs）留到還原：停下來後頁面上還有譯文，還原時要進每一份框架文件清乾淨（sweepPage）
    for (const el of [...frameCands.keys()]) candDrop(el);
    for (const [el, rec] of frameDocs) {
      if (rec.onLoad) { try { el.removeEventListener('load', rec.onLoad); } catch (_) { /* 忽略 */ } }
      rec.onLoad = null;
    }
    frameDirty.clear();
    watchedDocs = new WeakSet();
    frameOverflow = false;
    frameMiss = false;
    frameSweepDue = false;
    frameResizeOn = false;   // 監聽在 activeListeners 裡，呼叫端接著一起解除
    if (frameSweepTimer !== null) { clearTimeout(frameSweepTimer); frameSweepTimer = null; }
  }

  // ---- 掃描與動態內容 ----
  function adopt(found, initial) {
    const w = view().webpage;
    let acc = 0;
    const counts = { found: found.length, queued: 0, observed: 0, skipped: 0, memo: 0, opt: 0, ph: 0 };
    for (const c of found) {
      if (!c.frag && !c.ph && !c.prefix && pieceGroups.has(c.el)) {
        // 已切成句段：直屬子節點沒增減 → 各句段自己比對文字；有增減（或切到雙語等）→ 句段丟掉、整段重新登記（要送時再切）
        if (piecesHold(c.el)) {
          for (const Q of [...pieceGroups.get(c.el).ps]) if (byId.get(Q.id) === Q) onParaChanged(Q);
          continue;
        }
        unpiece(c.el);
      }
      const old = paras.get(c.frag ? c.key : c.el);
      if (old && old.frag === !!c.frag && old.el === c.el && old.ph === !!c.ph) {
        if (old.frag) old.nodes = c.nodes.slice();   // 片段的節點以最新一次掃描為準
        onParaChanged(old);
        continue;
      }
      if (old) dropPara(old);   // 同一個節點換了身分（片段 ↔ 一般段落）
      const P = register(c.el, c.prefix, { scope: c.scope, inSec: c.inSec }, c);
      if (P.ph) counts.ph++;
      else if (P.opt) counts.opt++;
      if (!c.prefix && !P.ph && !P.skip && ctlParas.size) dropInnerButtons(P);   // 外層被略過（不翻）時按鈕段落留著
      if (P.skip) { counts.skipped++; continue; }
      if (applyMemo(P)) { counts.memo++; continue; }
      if (initial && acc < w.immediateChars) {
        acc += P.text.length;
        enqueue(P, false);
        counts.queued++;
        continue;
      }
      // 片段段落不交給可視範圍觀察（它的容器可能還有別的段落）：直接排隊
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
    // opt／ph／shadow／bf：選項段、提示字段、掛了觀察的 shadow root 數、收進來的沒有網址的同源框架數
    diag('web-scan', { initial, ...counts, shadow: rootCount, bf: frameDocs.size });
  }

  // 已翻（或排隊中）段落的文字被網頁改掉：拿掉舊譯文、重新排進待翻
  function onParaChanged(P) {
    if (!paraAlive(P)) {
      if (P.state !== 'sending') dropPara(P);
      return;
    }
    if (P.state === 'sending') return;   // 回來時寫入前的核對會處理
    if (P.skip === 'fight') return;      // 和網站拉鋸放棄的段落：不再動
    if (inEditor(P.el)) { if (P.skip !== 'editable') lockPara(P); return; }   // 變成在編輯區裡：不再動（不放回、不重翻）
    if (orderBroken(P.box || P.el, P)) {
      // 行內重排搬過元素的段落，子節點被網站動過（增減、或只是把既有節點搬回原順序——文字沒變也算，下面的捷徑看不出來）：
      // 先放回原本的順序與原文，再照「內容變了」重來（對照表命中就不重送）；一再發生 → 這一段改用現行格式
      inlineTick(P);
      removeTr(P);
    } else {
      const before = P.text;
      const x = xOf(P);
      // 原地換過字的段落：文字節點換了（網站把節點換成原文的新節點、增減子節點）也要作廢重建（修訂 4）
      const nodesChanged = P.wrote.length > 0 && !sameNodes(x.tnodes, P.tn.map((t) => t.node));
      if (x.text === before && !nodesChanged) {
        if (P.frag && P.state === 'idle') enqueue(P, false);   // 片段沒有可視範圍觀察：離開又放回來時直接排隊
        return;
      }
      if (x.text === before && fightTick(P)) return;   // 同樣的原文一再被換成新節點：拉鋸上限
    }
    if (!P.frag && !P.ph && resegment(P)) return;
    retranslate(P);
  }

  // 框架把換過字的節點換成原文的新節點（React 式重繪）：同一段元素在 WEB_FIGHT_WINDOW_MS 內第 WEB_FIGHT_MAX 次就放棄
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

  // 框架把原文寫回換過字的節點：重新寫入譯文；同一節點在 WEB_FIGHT_WINDOW_MS 內第 WEB_FIGHT_MAX 次就放棄該段
  function writeBack(node, r) {
    const now = performance.now();
    if (!r.t0 || now - r.t0 > WEB_FIGHT_WINDOW_MS) { r.t0 = now; r.hits = 0; }
    r.hits++;
    if (r.hits >= WEB_FIGHT_MAX) { giveUp(r.P); return; }
    if (inEditor(upOf(node))) { owned.delete(node); return; }   // 變成在編輯區裡：不再寫回，節點交還
    node.nodeValue = r.written;
  }

  // 放棄這一段（和網站拉鋸）：換過的字放回原文（網站已寫回的保留網站的）、之後不再換字（重建出來的段落含這些節點也不換）；
  // 記一筆（只有數量）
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

  // 文字變了：照目前結構重新分段。這一段已經不是一整段（例如網站插入了區塊、變成混合容器）→ 丟掉、改用新的分段，回 true；
  // 還是一整段 → 底下新冒出來的段落（如果有）一起登記，回 false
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
    P.ver++;   // 在途的結果作廢（修訂 1）
    const old = P.text;
    classify(P);
    if (P.text !== old) {
      P.split = false;   // 內容換了：帶標記重新試一次
      if (P.noInline !== 'fight') P.noInline = false;   // 行內重排也再試（和網站拉鋸過的不試）
    }
    if (P.skip) {
      P.state = 'skip';
      if (!P.prefix && !P.frag && !P.ph) readoptButtons(P);
      return;
    }
    // 外層原本被略過（例如太長）、改字後變成要翻：底下單獨成段的按鈕丟掉，和登記時一樣只翻一次
    if (!P.prefix && !P.ph && ctlParas.size) dropInnerButtons(P);
    if (P.state === 'queued') return;   // 還沒送：送出時用新的文字
    P.state = 'idle';
    enqueue(P, false);
  }

  // 外層改字後變成略過：先前被丟掉的按鈕重新各自成段（對照表有譯文就立即重現）
  function readoptButtons(P) {
    const root = { el: P.el, scope: P.ctx && P.ctx.scope, inSec: !!(P.ctx && P.ctx.inSec) };
    const found = [];
    const elsUnder = (el) => (tagOf(el) === 'IFRAME' ? [] : Array.from(kidsOf(el)).filter((k) => k.nodeType === 1));   // 不進框架
    const hasBlock = (el) => {
      const stack = elsUnder(el);
      while (stack.length) { const k = stack.pop(); if (isBlockish(k)) return true; stack.push(...elsUnder(k)); }
      return false;
    };
    // 段落裡的按鈕（照文件順序；querySelectorAll 進不了 shadow root，自己走）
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
      if (n.nodeType === 1 && isFrameBody(n)) return null;   // 段落不跨框架邊界：框架裡的節點不算外層段落的
      n = upOf(n);
    }
    return null;
  }

  function isOwnNode(n) {
    if (n && n.nodeType === 3) return madeText.has(n);   // 行內重排新建的文字節點
    return !!n && n.nodeType === 1 && (attrOfEl(n, 'data-imt-tr') !== null || n.id === BALL_ID || n.id === WEB_STYLE_ID || n.id === SELECTION_HOST_ID || n.id === INPUT_HOST_ID || n.id === WRITE_HOST_ID || n.id === IMAGE_HOST_ID || n.id === LIVE_HOST_ID);
  }

  // details 展開／收合（不在變動觀察裡）：展開後新看得到的未翻內容排入重掃（web-fixes2 步驟 1）
  function onDetailsToggle(e) {
    if (state !== 'on' || halted) return;
    const d = e && e.target;
    if (!d || d.nodeType !== 1 || tagOf(d) !== 'DETAILS') return;
    scheduleReveal();
  }

  // 藏著的元素可能變看得到了：節流地重新看一次記下來的清單（不碰已翻段落，只決定要不要重掃）
  function scheduleReveal() {
    if (!hiddenSeen.size && !pageHidden && !lateHosts.size && !frameCands.size && !frameOverflow && !frameMiss) return;
    revealDue = true;
    if (mutTimer === null) mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
  }

  // 純 CSS :hover／:focus 的選單沒有任何屬性變動：使用者移過去、Tab 到時也重新看
  function onRevealHint(e) {
    if (!e || e.isTrusted !== true || state !== 'on' || halted) return;
    scheduleReveal();
  }

  // 欄位的 placeholder 屬性變了（plans/imt-lite-web-embedded.md 第 2 項）。值是我們寫的 → 不理（自己的寫入不會引起重掃）；
  // 網站寫回原文 → 重新寫入譯文；網站寫成新的字 → 當新原文重送；還沒登記的欄位交給重掃。
  // 同一個欄位在 WEB_FIGHT_WINDOW_MS 內被網站改第 WEB_FIGHT_MAX 次（一再寫回、打字機式的輪播提示字）就放棄、留網站的值
  function onPhAttr(el) {
    if (!el || el.nodeType !== 1 || !WEB_FIELD_TAGS.has(tagOf(el)) || !inPlace()) return;
    const v = attrOfEl(el, 'placeholder');
    const own = phOwned.get(el);
    if (own && v === own.written) return;
    const P = paras.get(el);
    if (!P || !P.ph) { if (v !== null) addedRoots.add(el); return; }
    if (P.skip === 'fight') return;
    if (!own && normalizeWebText(v === null ? '' : v) === P.text) return;   // 自己放回原文的那一下、或值沒變
    if (fightTick(P)) return;
    if (own && v === own.orig) { el.setAttribute('placeholder', own.written); return; }
    phOwned.delete(el);
    P.ver++;
    changedParas.add(P);
  }

  // slot 指派可能變了（plans/imt-lite-web-embedded.md 第 3 項）：宿主子節點的 slot 屬性、<slot> 的 name 屬性、shadow root 上的 slotchange。
  // 只記下宿主，實際核對在 slotCheck（自己插、拿譯文元素也會引起 slotchange：核對時網站節點的指派沒變就什麼都不做）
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

  // 核對記下來的宿主：每個子節點現在放進哪個 slot，和掃到時記的比。
  // 放不進任何 slot（畫不出來了）→ 底下的段落作廢（moved）；新放進來、換了 slot → 那個節點重掃（換 slot 的先作廢，譯文元素才會跟到新的 slot）；
  // 原本待的 slot → 所在的段落重新比對文字、容器重掃（行內片段要重新分段、slot 空了要顯示它自己的預設內容）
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
          // 這個 slot 有東西放進來：它自己的預設內容不畫了
          const own = cur.childNodes || [];
          for (let k = 0; k < own.length; k++) moved.add(own[k]);
          changed.push(cur);
          roots.push(c.nodeType === 1 ? c : cur);
          continue;
        }
        // 指派沒變、slot 名字卻和接在後面的譯文元素不一樣（沒記到的換 slot）：作廢重來
        const P = c.nodeType === 1 ? paras.get(c) : null;
        if (P && P.trEl && P.trEl.parentNode === host && (attrOfEl(P.trEl, 'slot') || '') !== (attrOfEl(c, 'slot') || '')) { moved.add(c); roots.push(c); }
      }
    }
  }

  // 放進來的東西變了的 slot 現在空了（來源全部被拿掉；我們接在來源後面的譯文元素也清掉了）：畫出來的是它自己的預設內容 → 排進下一輪重掃。
  // 在一輪變動處理的最後才看：那時作廢段落的譯文元素已經拿掉，不會還佔著 slot。回 true＝有排
  function slotEmptied() {
    let due = false;
    for (const slot of [...slotDirty]) {
      slotDirty.delete(slot);
      if (!slot.isConnected) continue;
      let got = null;
      try { got = typeof slot.assignedNodes === 'function' ? slot.assignedNodes() : null; } catch (_) { got = null; }
      if (got && got.length) continue;   // 還有東西放在裡面：由 slotCheck 逐個核對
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
        // 換過字的節點被改（核心 3）：值是我們寫的 → 不理；網站寫回原文 → 重新寫入譯文（拉鋸上限）；
        // 寫成新的字 → 節點交還網站，段落照「文字變了」重翻（在途結果作廢）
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
          if (sw === String(node.nodeValue || '')) continue;   // 自己放回原文的那一下
        }
        const parent = upOf(r.target);
        if (parent) {
          changedNodes.add(parent);
          // 沒有已登記段落祖先的文字（例如原本只有空白）：也當新增子樹重新掃（mutationTick 會先看 paraOf）
          if (parent.nodeType === 1) addedRoots.add(parent);
        }
        continue;
      }
      if (r.type !== 'childList') continue;
      if (r.target === doc.documentElement) { ballCheck = true; continue; }
      // 框架文件的 Document／<html> 的子節點變了（document.open() 重寫、<html>／<body> 被換掉）：記下那個框架，變動處理時核對
      const rt = r.target;
      const fdoc = rt && rt.nodeType === 9 ? rt : (rt && rt.nodeType === 1 && rt.parentNode && rt.parentNode.nodeType === 9 ? rt.parentNode : null);
      if (fdoc && !isMain(fdoc)) {
        const fe = frameElOf(fdoc);
        if (fe) frameDirty.add(fe);
        continue;
      }
      const added = Array.from(r.addedNodes || []).filter((n) => !isOwnNode(n));
      const removed = Array.from(r.removedNodes || []).filter((n) => !isOwnNode(n));
      if (!added.length && !removed.length) continue;   // 只有自己插入／拿掉的譯文
      // shadow root 自己的子節點增減：算在宿主上（段落表、重掃的起點都是元素）
      const target = r.target && r.target.nodeType === 11 && r.target.host ? r.target.host : r.target;
      changedNodes.add(target);
      // 宿主的子節點增減：指派跟著變。被拿掉的來源原本待的 slot 記下來（空了要掃預設內容、行內片段要重新分段）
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
      // 新增文字節點：所在元素當新增子樹重掃
      if (target && target.nodeType === 1 && added.some((a) => a.nodeType === 3)) addedRoots.add(target);
    }
    if (mutTimer === null && (revealDue || ballCheck || frameDirty.size || slotHosts.size || slotDirty.size || changedNodes.size || changedParas.size || addedRoots.size || removedFrom.size)) {
      mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
    }
  }

  // 記下來的藏著元素裡已經看得到的：從清單拿掉，交給變動處理（在已翻段落裡 → 照文字已變；其餘 → 該子樹重掃）。
  // 看得到＝自己和祖先（到翻譯範圍為止）都沒被略過（沿用 skipOf 的判斷：display:contents 不算藏著、visibility 要看）
  function revealCheck(changed, roots) {
    revealDue = false;
    if (pageHidden) {
      pageHidden = false;
      if (scopeRoot()) { scanAll(false); return; }
      if (pageHidden) return;   // 還是藏著（scopeRoot 又記了一次）
    }
    const root = scopeRoot();
    if (!root) return;
    for (const el of [...hiddenSeen]) {
      if (!alive(el) || !isWithin(el, root.el, null)) { hiddenSeen.delete(el); continue; }
      // 欄位本身在 skipOf 一律略過：記下來的是「提示字因為欄位藏著沒收」，只看還藏不藏
      const field = WEB_FIELD_TAGS.has(tagOf(el));
      if (field ? hiddenReason(el) : skipOf(el)) continue;
      if (ancestry(field ? upOf(el) : el, root).excluded) continue;   // 祖先還藏著（藏著的祖先已另外記下）
      hiddenSeen.delete(el);
      changed.push(el);
      roots.push(el);
    }
  }

  // 掃到時還沒有 shadow root 的自訂元素（attachShadow 沒有變動通知、也不 hook）：之後有了 open shadow root 就補掃它
  function lateCheck(changed, roots) {
    for (const el of [...lateHosts]) {
      if (!el.isConnected) { lateHosts.delete(el); continue; }
      if (!openRoot(el)) continue;
      lateHosts.delete(el);
      changed.push(el);
      roots.push(el);
    }
  }

  // 祖先有沒有被排除（或不在範圍內）；回 { excluded, inSec }（inSec 含 node 自己）
  function ancestry(node, ctx) {
    const chain = [];
    let n = node;
    while (n && n !== ctx.el) {
      if (unslotted(n)) return { excluded: true, inSec: false };   // 宿主的子節點沒放進任何 slot：畫不出來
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
      // 拿掉子節點的容器裡有行內段落（連結、片段等）：重新分段（可能要收回成一整段）
      const hosts = new Set();
      for (const B of ctlParas) hosts.add(B.frag ? B.el : upOf(B.el));
      for (const t of removedFrom) if (hosts.has(t)) roots.push(t);
      removedFrom.clear();
    }
    if (revealDue && frameOverflow) frameSweepDue = true;   // 「顯示出來」訊號：候選名單滿過的話，另外重新看一次主文件的框架
    if (revealDue) revealCheck(changed, roots);
    if (lateHosts.size) lateCheck(changed, roots);
    if (frameDocs.size || frameCands.size || frameDirty.size || frameSweepDue) frameCheck(changed, roots);
    let pruned = 0;
    if (slotHosts.size) {
      const moved = new Set();
      slotCheck(changed, roots, moved);
      // 指派變了的節點底下的段落先作廢（譯文拿掉）；還畫得出來的在下面重掃時重新登記（對照表有就直接套）
      if (moved.size) {
        for (const P of [...paras.values()]) {
          for (let n = P.key || P.el; n; n = upOf(n)) if (moved.has(n)) { dropPara(P); pruned++; break; }
        }
      }
    }
    const seen = new Set();
    // 換過字的節點被網站寫成新的字：直接找到它的段落（片段段落用 paraOf 找不到）
    for (const P of [...changedParas]) if (byId.get(P.id) === P && !seen.has(P)) { seen.add(P); onParaChanged(P); }
    changedParas.clear();
    for (const node of changed) {
      const P = paraOf(node);
      if (P && !seen.has(P)) { seen.add(P); onParaChanged(P); }
    }
    const root = scopeRoot();
    let added = 0;
    if (root) {
      const done = new Set();
      const fields = inPlace();
      for (const r of roots) {
        if (!alive(r)) continue;
        if (paraOf(r)) {
          // 已登記段落裡新增的東西由該段的文字比對處理；欄位的提示字不在段落文字裡 → 只另外收提示字（只看新增的這一塊）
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
    // 被網頁移除的段落（不在送出中的）從表裡拿掉
    for (const P of [...paras.values()]) {
      if (P.state !== 'sending' && !paraAlive(P)) { dropPara(P); pruned++; }
    }
    // 換過字、已離開文件的節點不再佔用（記憶體裡的原文移到 lost：網站之後把它放回來時，擷取文字照樣讀原文）
    for (const [n, r] of [...owned]) if (!alive(n)) { owned.delete(n); lost.set(n, r); }
    for (const el of [...ordered.keys()]) if (!alive(el)) ordered.delete(el);   // 搬過元素、已離開文件的段落元素：不再記
    // 句段全部不在表上了（段落被網站移除、句段被丟掉）：這一組不再記（送出中的句段還在表上，組留到它被丟掉）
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
        // 下拉選單進入範圍：它的選項段落一起排隊（選項自己觀察不到，見 ioWatch）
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
  // 標題有沒有作用：最上層頁、網頁模型不是 Google／PLaMo（不認得或還沒讀到設定的 null 當作 Claude）。
  // 標題相關的行為（送出、對照表鍵、標題變了重送）全部只在這裡成立時發生
  function webTitleActive() {
    if (frame) return false;
    const m = liveView ? webEngine() : null;   // 暫時改用 Google 時照 Google（不送標題）
    return m !== 'plamo' && m !== 'google';
  }

  // 網頁翻譯實際會用的引擎：伺服器最後說的（同一個設定模型才算數）；舊伺服器、還沒讀到 → 設定的模型
  function webEngine() {
    const m = view().webpageModel;
    return liveView && engineSeen && engineSeen.model === m ? engineSeen.engine : m;
  }

  // 對照表裡的譯文是暫時改用的引擎翻的（實際引擎和設定的模型不同）
  function memoOnFallback() {
    return memoEngine !== undefined && memoModel !== undefined && memoEngine !== memoModel;
  }

  // 對照表的引擎世代：實際引擎變了（暫時改用 Google、或 Claude 恢復）→ 對照表清掉（和換模型同一套），之後照新引擎重送。回 true＝有變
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

  // 批次回應帶回的實際引擎（fallback；沒有＝送出時設定的模型）和目前世代不同 → 換世代（只看這一輪送出的）
  function noteBatchEngine(rec, fb) {
    const actual = fb || rec.model;
    if (!liveView || rec.gen !== gen || state !== 'on' || rec.model !== liveView.webpageModel) return;
    if (fb && fallbackNoted !== pageKey) {
      fallbackNoted = pageKey;
      diag('web-fallback', { engine: fb });
      showBubble(fallbackNoteKey(fb));
    }
    if (actual === webEngine()) return;
    engineSeen = { model: rec.model, engine: actual };
    syncMemoEngine('batch');
  }

  // 現在的分頁標題（正規化後，可能是空字串）；標題沒有作用時一律空字串
  function webTitleNow() {
    if (!webTitleActive()) return '';
    let raw = '';
    try { raw = doc.title; } catch (_) { raw = ''; }
    return webPageTitleOf(raw);
  }

  // 一段（照送法的 items）該記成 P.tctx 的值：標題有作用、而且有一筆適用 → title；否則 null（不因標題重送）
  function webTitleCtx(items, title) {
    return webTitleActive() && items.some(webTitleApplies) ? title : null;
  }

  // <head> 有變動（<title> 的字被改、整個被換掉、網站插 style）：只重排去抖動計時器，到時才讀標題比較
  function onTitleMutation() {
    scheduleTitleCheck();
  }

  function scheduleTitleCheck() {
    if (frame || state !== 'on') return;
    if (titleTimer !== null) clearTimeout(titleTimer);
    titleTimer = setTimeout(g(titleCheck, 'web-title'), WEB_TITLE_SETTLE_MS);
  }

  // 這段是不是用舊標題翻的、該改用 t 重送：已翻好、還在頁面上、適用標題、記的標題和 t 不同
  function titleStale(P, t) {
    return P.state === 'done' && P.tctx !== null && P.tctx !== undefined && P.tctx !== t && !P.skip && byId.get(P.id) === P && paraAlive(P);
  }

  // 標題穩定下來了：仍留著、記的標題和現在不同的適用段落重送（每頁最多 WEB_TITLE_RESEND_MAX_ROUNDS 輪，真的有東西要重送才算一輪）。
  // 不拿「和上一次穩定的標題一樣」當捷徑：標題短暫變一下又變回來（聊天網站閃「New message!」）時，那段時間送出的短字是用暫時的標題翻的，
  // 穩定值沒變也要修正；重送失敗保留舊譯文的段落也靠這裡下次再試。
  // 正在送的批次不動，等它回來（onBatchDone 補排，算在同一輪）。每頁用量暫停中不重送（使用者按「繼續」時 resumeBudget 補排一次檢查）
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
    diag('web-title-resend', { round: titleRounds, paras: list.length, flying, len: t.length });   // 只有數量與長度
    for (const P of list) titleResend(P);
  }

  function titleResendIfStale(P, t) {
    if (titleStale(P, t)) titleResend(P);
  }

  // 重排一段：不走 retranslate（它先 removeTr，畫面會先變回原文）。舊譯文留在畫面上當成「轉交」給下一筆的暫時譯文
  //（sendBatch 接手、新譯文回來時同一個同步流程換字）。和一般轉交不同的是失敗方向：重送失敗、停止、中止在途、每頁用量暫停時
  // 保留這份譯文、回到完成（keepBack）；還原、段落丟掉、換顯示方式、文字變了照舊真的收掉。
  // 對照表已有新標題的譯文 → enqueue 開頭的 applyMemo 直接換上（applyTranslation 先收掉轉交的譯文）
  function titleResend(P) {
    // keep：這份暫時譯文本來就是翻好的——重送失敗、停止、中止、用量暫停時保留它、回到完成（keepBack），不像一般轉交那樣收回成原文
    P.provisional = { rec: null, attempt: -1, res: P.res, keep: true };
    P.ver++;   // 舊的在途結果作廢
    P.state = 'idle';
    enqueue(P, false);
  }

  // ---- 站內換頁（SPA）：路徑＋查詢字串變了才算（同頁 #錨點不算）----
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
    const continuous = frame ? true : view().webpage.continuous;   // 框架：照最上層的工作階段接著翻
    diag('web-nav', { continuous });
    if (!continuous) {
      restore('nav');
      return;
    }
    // 舊頁的請求作廢；還在頁面上、已翻好的段落留著；其餘重新掃描
    gen++;
    halted = null;
    abortInflight();
    clearQueues();
    budget.resume();
    pausedNotified = false;
    titleRounds = 0;   // 標題變了重送的輪數每頁重算
    titleCapped = false;
    titleDiagLen = -1;
    for (const P of [...paras.values()]) if (P.state !== 'done' || !paraAlive(P)) dropPara(P);
    if (!frame) extendActiveSite();
    scanAll(true);
    pump();
    // 留著的段落是用上一頁的標題翻的：換頁後也排一次標題檢查（網站換頁沿用同一個元素、原文剛好一樣的短字，不經過這裡就不會重送）
    scheduleTitleCheck();
  }

  // ---- 連續翻譯清單（設計第 8 節）：以 location.origin 為鍵，存 GM 儲存（網頁偽造不了）----
  function activeSiteHas() {
    return activeSitesHas(readStored(WEB_KEY_ACTIVE, ''), location.origin, Date.now());
  }

  function addActiveSite() {
    writeStored(WEB_KEY_ACTIVE, toJson(activeSitesAdd(readStored(WEB_KEY_ACTIVE, ''), location.origin, Date.now())));
  }

  // 只在還有效時往後延（不會因為延長而重新起算 12 小時硬上限）
  function extendActiveSite() {
    if (view().webpage.continuous && activeSiteHas()) addActiveSite();
  }

  function removeActiveSite() {
    const raw = readStored(WEB_KEY_ACTIVE, '');
    if (!hasOwnKey(parseActiveSites(raw), location.origin)) return;
    writeStored(WEB_KEY_ACTIVE, toJson(activeSitesRemove(raw, location.origin)));
  }

  // ---- 開始、還原 ----
  function toggle(source) {
    if (dead) return;
    if (!decision.active) {
      diag('web-trigger', { source, ignored: decision.reason });
      return;
    }
    ensureBall();
    if (state === 'off') start(source);
    else if (state === 'on' && !halted && pausedNotified) resumeBudget();   // 真的有段落被擋下來才是「繼續」
    else restore('user');
  }

  function resumeBudget() {
    budget.resume();
    pausedNotified = false;
    hideBubble();
    diag('web-budget', { paused: false });
    pump();
    // 暫停期間標題變了不重送（titleCheck 直接返回）：繼續之後補排一次檢查，不必等 <head> 下一次變動
    scheduleTitleCheck();
  }

  // trigger：'ball'｜'key'｜'menu'（使用者親手）、'continuous'（連續翻譯清單）、'auto'（總是自動翻譯）、'frame'（框架跟著最上層）
  function start(trigger) {
    state = 'starting';
    halted = null;
    const my = ++startSeq;
    hideBubble();
    refreshBall();
    diag('web-trigger', { source: trigger });
    callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：使用者有動作了，順便查新版（外層自己節流）
    if (!pairedOrigin() || readCredential() === '') {
      startFailed(trigger, 'notPaired', 0, null);
      return;
    }
    // 這一頁讀過設定（liveView）就沿用、從對照表立即重現、不重讀。例外：對照表是暫時改用的引擎翻的（Claude Code 沒裝／沒登入時的
    // Google）→ 先重讀拿伺服器現在實際用的引擎（meta.webpageEngine），世代變了先清對照表再開始（Claude 恢復後重新翻譯 → 整頁重送
    // 拿 Claude 的譯文）。這時帶 ?claude=fresh：段落全在對照表裡不會送功能請求，請伺服器先確認一次 Claude 狀態再回（照 60 秒間隔）。
    // 重讀失敗照以前沿用手上的設定開始
    const onFallback = memoOnFallback();
    if (liveView && !onFallback) { begin(trigger); return; }
    const had = !!liveView;
    readSettings((r, stale) => {
      if (my !== startSeq || state !== 'starting') return;
      const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
      if (!out.ok && had && liveView) { begin(trigger); return; }
      if (!out.ok) {
        startFailed(trigger, out.issue, r.status, r.failure);
        return;
      }
      // 回應裡的 settings 含通行碼：只抽白名單欄位。stale＝送出後面板已寫入成功，沿用那份
      if (!stale) adoptSettings(r.json.settings);
      if (fs && liveView) liveView = { ...liveView, displayMode: fs.mode };   // 框架：顯示方式照最上層的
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
    }, onFallback, onFallback);
  }

  // 使用者親手觸發才跳提示（不然伺服器沒開時每個自動翻譯的網頁都跳一次）
  function startFailed(trigger, issue, status, failure) {
    state = 'off';
    diag('web-settings', { ok: false, status: Number(status) || 0, failure: failure || null, issue, trigger });
    if (fs) frameStop('failed', 'halted', String(issue || ''));   // 框架：不每秒重試，等最上層下一次開始
    refreshBall();
    if (isUserTrigger(trigger)) showBubble(issue);
  }

  function isUserTrigger(trigger) { return trigger === 'ball' || trigger === 'key' || trigger === 'menu'; }

  // restart：面板改語言或範圍後的重新開始，連續翻譯清單不新增也不延長
  function begin(trigger, restart) {
    state = 'on';
    halted = null;
    gen++;
    startTrigger = trigger;
    pageKey = currentPageKey();
    budget.resume();
    pausedNotified = false;
    inlineOff = '';   // 行內重排：每次開始重新試（換了翻譯引擎、伺服器更新後就能用）
    injectStyle();
    const w = view().webpage;
    if (w.continuous && !restart) {
      // 使用者親手啟動才建立／延長；連續翻譯接手只在還有效時延長；自動翻譯不寫
      if (isUserTrigger(trigger)) addActiveSite();
      else if (trigger === 'continuous') extendActiveSite();
    }
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(g(onIntersections, 'web-io'), { rootMargin: WEB_IO_MARGIN });
    }
    if (typeof MutationObserver === 'function' && doc.body) {
      mo = new MutationObserver(g(onMutations, 'web-mo'));
      // 屬性只用來重新看「因藏著而略過」的元素（展開選單、切換面板；web-fixes2 步驟 1）
      // placeholder：網站自己改提示字（僅譯文模式才用到；open shadow root 走到時各自掛同一組設定，見 watchRoot）
      mo.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: WEB_WATCH_ATTRS });
      // <html>：懸浮球被網頁移除時補回（childList）；整頁藏在 <html> 上（載入中的 class、hidden）解除時重掃（屬性，只看 <html> 自己）
      mo.observe(doc.documentElement, { childList: true, attributes: true, attributeFilter: WEB_REVEAL_ATTRS });
    }
    // 頁面標題（最上層頁才看）：<title> 的字被改、或整個 <title> 被換掉都收得到；回呼只重排去抖動計時器
    titleSeen = webTitleNow();
    titleRounds = 0;
    titleCapped = false;
    titleDiagLen = -1;
    if (!frame && typeof MutationObserver === 'function' && doc.head) {
      tmo = new MutationObserver(g(onTitleMutation, 'web-title-mo'));
      tmo.observe(doc.head, { childList: true, characterData: true, subtree: true });
    }
    listen(activeListeners, win, 'popstate', checkNav);
    listen(activeListeners, win, 'hashchange', checkNav);
    listen(activeListeners, doc, 'toggle', onDetailsToggle, true);   // toggle 不冒泡：用捕獲階段接
    listen(activeListeners, doc, 'mouseover', onRevealHint, { capture: true, passive: true });
    listen(activeListeners, doc, 'focusin', onRevealHint, { capture: true, passive: true });
    diag('web-start', { trigger, scope: w.scope, mode: view().displayMode, memo: memo.size });
    sessBegin();
    hiddenSeen.clear();   // 閒置時抽樣記到的不算
    pageHidden = false;
    rootCount = 0;
    scanAll(true);
    pump();
  }

  // why：'user'（使用者親手還原）｜'nav'（換頁且沒開連續翻譯）｜'error'｜'settings'（接著重新開始）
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
    refreshBall();
  }

  // 讀設定（開始翻譯與面板共用一筆；fresh＝另送）。stale＝送出後 liveView 已換過
  // claudeFresh：請伺服器先確認一次 Claude 狀態再回（?claude=fresh；舊伺服器忽略這個參數）
  function readSettings(cb, fresh, claudeFresh) {
    if (reading && !fresh) { reading.cbs.push(cb); return; }
    const rd = { cbs: [cb], epoch: settingsEpoch };
    reading = rd;
    webRequest('GET', claudeFresh ? '/api/settings?claude=fresh' : '/api/settings', undefined, REQUEST_TIMEOUT_MS, (r) => {
      if (reading === rd) reading = null;
      const stale = rd.epoch !== settingsEpoch;
      if (r.status === 200 && isObj(r.json) && isObj(r.json.settings)) {   // 伺服器能力，與設定新舊無關
        webModels = webModelsOf(r.json.meta);
        inlineMin = isObj(r.json.meta) && r.json.meta.inlineMinUnits === 1 ? 1 : 2;
        engineSeen = webEngineSeenOf(r.json.settings, r.json.meta);
      }
      for (const f of rd.cbs) f(r, stale);
    });
  }

  // 有譯文時（計畫 B8）語言或範圍變了重新開始、只換顯示方式就地切換
  function adoptSettings(settings) {
    const old = liveView;
    const oldLang = uiLang();
    liveView = webSettingsView(settings);
    settingsEpoch++;
    writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
    const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
    if (uiNow) writeStored('uiLang', uiNow);
    decision = decide(liveView);
    if (uiLang() !== oldLang) relangBall(oldLang);
    // 換了網頁模型（面板、設定頁、別的分頁都算）：記住的譯文是舊模型翻的（對照表的鍵不含模型）→ 丟掉；
    // 翻譯中或已停下（例如 Google／PLaMo 出錯停下）→ 整頁用新模型重翻（也清掉停止原因、行內重排重新試）
    if (memoModel !== undefined && memoModel !== liveView.webpageModel) {
      diag('web-model', { from: memoModel, to: liveView.webpageModel, state, memo: memo.size });
      memo.clear();
      memoEngine = undefined;   // 已經清過：下面只記新的引擎
    }
    memoModel = liveView.webpageModel;
    syncMemoEngine('settings');   // 模型沒變、實際引擎變了（暫時改用 Google、Claude 恢復）也清
    const modelChanged = !!old && old.webpageModel !== liveView.webpageModel;
    if (!old || state !== 'on') return;
    if (modelChanged) { restartForSettings(); return; }
    // 已停止的頁面：只還原成原文，不重新開始（停止的原因還在）
    if (old.targetLang !== liveView.targetLang || old.webpage.scope !== liveView.webpage.scope) { if (halted) restore('settings'); else restartForSettings(); }
    else if (old.displayMode !== liveView.displayMode) reapplyDisplayMode();
  }

  // 照原本的啟動方式重新開始（翻過的段落用對照表）
  function restartForSettings() {
    const trigger = startTrigger;
    restore('settings');
    begin(trigger, true);
  }

  // 譯文照新的顯示方式重放：雙語 ↔ 僅譯文都用記住的譯文（res），不送請求。例外：雙語翻的多節點段落切到僅譯文
  // 沒有逐節點的譯文 → applyTranslation 會另送一次帶標記的請求。在途的結果作廢（回來時重新照新的顯示方式排）
  // 選項與提示字只在僅譯文模式翻：切到雙語 → 這些段落丟掉（字、value、placeholder 放回原樣）；切到僅譯文 → 重掃把它們收進來
  function reapplyDisplayMode() {
    sessMode();
    const fields = inPlace();
    let pieced = false;
    for (const P of [...paras.values()]) {
      if (!fields && (P.ph || P.opt)) { dropPara(P); continue; }
      if (!fields && P.piece) { dropPara(P); pieced = true; continue; }   // 句段只在僅譯文模式：丟掉，重掃時整段重新登記

      if (P.state === 'sending') { retractProvisional(P); P.ver++; continue; }
      if (P.provisional) { retractProvisional(P); continue; }   // 等重試、排隊中的轉交譯文：只收回，狀態與版本不動（之後照新的顯示方式送）
      if (P.state === 'skip' && P.skip === 'too-many-nodes') { retranslate(P); continue; }
      if (P.state !== 'done' || !P.res) continue;
      applyTranslation(P, inPlace() && P.res.inl ? P.res.inl : P.res.segs && inPlace() ? { segs: P.res.segs } : P.res.text);
    }
    if (!fields) pieceGroups.clear();
    if ((fields || pieced) && !halted) scanAll(false);
  }

  // ---- 懸浮球（設計第 7 節）----
  // closed shadow root 只是樣式封裝，不是安全隔離：網頁仍能移除宿主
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
    try { ballHost.remove(); } catch (_) { /* 忽略 */ }
    ballHost = null;
    ballRoot = null;
    ballEl = null;
    ballLabelEl = null;
    bubbleEl = null;
    diag('web-ball', { action: 'unmount' });
  }

  // 球上的字（照介面語言）
  function ballLabelFor(lang) { return lang === 'en' ? 'T' : (lang === 'ja' ? '訳' : '譯'); }

  // 介面語言換了（跟著預設目標語言時改了目標語言：這個面板、設定頁或別的分頁改的都算）：球上的字、提示字型、
  // 滑過的說明換新語言；面板開著 → 關掉照新語言重開（面板的固定文字只在打開時畫）
  function relangBall(from) {
    if (!ballEl) return;
    const lang = uiLang();
    ballLabelEl.textContent = ballLabelFor(lang);
    bubbleEl.style.setProperty('font-family', fontFamilyFor(langTagFor(lang)));
    ballLook = '';   // refreshBall 照新語言重寫滑過的說明
    const reopen = !!panelEl;
    if (reopen) closePanel('lang');
    diag('web-ball', { action: 'lang', from, to: lang, reopen });
    if (reopen) openPanel();
    refreshBall();
  }

  // 設定換了（讀到伺服器的設定後）：該掛就掛、不該掛就拿掉
  function syncBall() {
    if (decision.showBall && !ballHost) mountBall();
    else if (!decision.showBall && ballHost) unmountBall();
  }

  // 被網頁移除就補回（最多 3 次）
  function ensureBall() {
    if (!decision.showBall) return;
    if (!ballHost) { mountBall(); return; }
    if (ballHost.isConnected || !doc.documentElement) return;
    if (ballReadds >= BALL_READD_MAX) return;
    ballReadds++;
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

  // 球藏不藏＝瀏覽器全螢幕中，或站內播放器開著（Prime Video，由 startBrowser 經 setSitePlayerOpen 告知）
  function applyFullscreen() {
    if (!ballHost) return;
    const hide = !!doc.fullscreenElement || sitePlayerOpen;
    setImportant(ballHost, { display: hide ? 'none' : 'block' });
    if (hide) closePanel(doc.fullscreenElement ? 'fullscreen' : 'player');
  }

  function setSitePlayerOpen(open) {
    sitePlayerOpen = open === true;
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

  // 只認使用者親手的點擊（網頁自己發的假事件 isTrusted 是 false）；拖曳放開的那一下不算。開／關小面板
  function onBallClick(e) {
    if (!e || e.isTrusted !== true) return;
    if (suppressClick) { suppressClick = false; return; }
    if (panelEl) closePanel('ball');
    else openPanel();
  }

  // ---- 小面板（球的兄弟節點、每次打開重建；只認 isTrusted）----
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
    // 直播字幕：只在 Twitch 頻道頁、YouTube 直播頁與一般影片多一列（點了關面板、交給直播字幕模組；不寫設定）。
    // 文字照模式：直播「直播字幕」、YouTube 一般影片「影片語音字幕」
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
    // 翻譯畫面上的圖（Alt+P）：游標經過漫畫頁這類新來源的候選之後才多這一列；開關＝畫面上有沒有在翻或翻好的圖。
    // 點了關面板、交給圖片模組；畫面上沒有候選時用球旁的小提示說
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
    // 主要按鈕：在翻或翻完＝明確的還原（暫停時 toggle() 會變成繼續，不用它）
    on(main, () => { closePanel('main'); if (state === 'off') toggle('ball'); else restore('user'); });
    on(resume, () => { closePanel('resume'); if (state === 'on' && !halted && pausedNotified) resumeBudget(); });
    on(sw, onAutoSwitch);
    on(open, () => {   // 同選單「開啟設定」
      closePanel('settings');
      win.open(`${pairedOrigin() || DEFAULT_SERVER_ORIGIN}/settings`, '_blank', 'noopener');
    });
    // 按下時焦點不離開網頁的輸入框（下拉選單例外）
    const keep = g((e) => {
      const tag = tagOf(e && e.target);
      if (trusted(e) && tag !== 'SELECT' && tag !== 'OPTION' && typeof e.preventDefault === 'function') e.preventDefault();
    }, 'web-panel-keep');
    p.addEventListener('pointerdown', keep);
    p.addEventListener('mousedown', keep);
    ballRoot.appendChild(p);
    panelEl = p;
    pnl = { sel, msel, mnote, mkey: null, mode, scope, resume, main, sw, note, msg, go: tx('menuTranslatePage') + (lang === 'en' ? ' (Alt+A)' : '（Alt+A）') };
    listen(panelListeners, win, 'pointerdown', onPanelOutside, true);
    // 先用手上的設定畫，每次打開都（檢查配對後）在背景重讀：拿到最新的模型與 PLaMo 能不能選（別的分頁改過也看得到）。
    // 舊伺服器（沒有 meta.webpageModels）讀過一次就不再每次重讀
    const read = (!liveView || webModels !== null) && !!pairedOrigin() && readCredential() !== '';
    panelMsg = liveView || read ? '' : 'notPaired';
    if (read) readSettings(onPanelRead);
    syncPanel();
    diag('web-panel', { action: 'open', read });
  }

  function closePanel(why) {
    if (!panelEl) return;
    unlistenAll(panelListeners);
    try { panelEl.remove(); } catch (_) { /* 忽略 */ }
    panelEl = null;
    pnl = null;
    diag('web-panel', { action: 'close', why });
  }

  // 點到面板與球以外就關（在 window 聽到的、closed shadow root 裡的事件，目標已換成宿主）
  function onPanelOutside(e) {
    if (!trusted(e) || !ballHost) return;
    for (let n = e.target, d = 0; n && d < 256; d++, n = n.parentNode || n.host || null) if (n === ballHost) return;
    closePanel('outside');
  }

  function onPanelRead(r, stale) {
    const out = settingsOutcome({ hasCredential: true, status: r.status, failure: r.failure, json: r.json });
    diag('web-panel', { action: 'read', ok: out.ok, status: finiteOr(r.status, 0), stale });
    if (stale) return;
    if (out.ok) { adoptSettings(r.json.settings); syncBall(); } else panelMsg = out.issue;
    syncPanel();
  }

  // 照設定（寫入中照送出的值）與狀態畫面板；範圍是 main-and-sidebar 時兩顆都不亮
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
    pnl.note.textContent = a.note ? t(a.note, lang) : '';
    pnl.note.hidden = !a.note;
    pnl.main.textContent = state === 'off' ? pnl.go : t('webShowOriginal', lang);
    pnl.resume.hidden = !(state === 'on' && !halted && pausedNotified);
    pnl.msg.textContent = panelMsg ? t(panelMsg, lang) : '';
    pnl.msg.hidden = !panelMsg;
    placePanel();
  }

  // 翻譯模型下拉：選項＝伺服器的清單；目前的值不在清單（例如 PLaMo 檔案被刪）照樣列出並標「找不到」；
  // 還沒讀到清單 → 只列目前的值、不能選；舊伺服器 → 同上，再加一行說明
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
        mk('option', '', (WEB_MODEL_NAMES[m] || t(WEB_MODEL_KEYS[m], lang)) + (missing ? t('webPanelModelMissing', lang) : ''), pnl.msel).value = m;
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

  function onAutoSwitch() {
    const a = webAutoSiteState(location.hostname, view());
    if (saving || a.locked || a.kind === 'parent') return;   // 只被上層網域涵蓋：說明已顯示，不送
    const site = noProto();
    site.host = siteHostOf(location.hostname);
    site.enabled = !a.on;
    saveQuick('autoTranslateSite', site, !a.on);
  }

  // 寫一項設定：一次只送一筆；沒配對只提示。內容用無原型物件；通行碼由 webRequest 送出當下才讀
  function saveQuick(key, value, shown) {
    const v = view();
    const cur = key === 'targetLang' ? v.targetLang : key === 'displayMode' ? v.displayMode : key === 'scope' ? v.webpage.scope
      : key === 'webpageModel' ? v.webpageModel : null;
    const bad = (key === 'targetLang' && TARGET_LANG_LIST.indexOf(value) === -1)
      || (key === 'webpageModel' && (!Array.isArray(webModels) || webModels.indexOf(value) === -1));   // 只送伺服器清單裡的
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
    const status = finiteOr(r.status, 0);
    const ok = status === 200 && isObj(r.json) && isObj(r.json.settings);
    const timeout = !ok && r.failure === 'timeout';
    diag('web-quick', ok ? { ok, status, key } : { ok: timeout ? null : false, status, key, failure: r.failure || null });
    if (timeout) {
      // 結果不明：重讀設定照讀到的畫
      readSettings((rr, stale) => {
        saving = null;
        if (settingsOutcome({ hasCredential: true, status: rr.status, failure: rr.failure, json: rr.json }).ok) {
          if (!stale) { adoptSettings(rr.json.settings); syncBall(); }
        } else panelMsg = 'webSaveFailed';
        syncPanel();
      }, true);
      return;
    }
    saving = null;
    if (ok) { adoptSettings(r.json.settings); syncBall(); }
    else if (status === 401) panelMsg = 'badToken';
    else panelMsg = status === 0 ? 'serverDown' : 'webSaveFailed';
    syncPanel();
  }

  // 上下拖曳：位移超過 5px 才算拖曳；放開後存位置（百分比），之後的頁面照用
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
    if (!d || !d.moved) return;
    suppressClick = true;
    const pct = ballPercentOf(currentTopPx(), viewH(), BALL_SIZE_PX, BALL_EDGE_MARGIN_PX);
    writeStored(BALL_KEY_TOP, pct);
    diag('web-ball', { action: 'moved', topPercent: pct });
  }

  // ---- Alt+A：焦點在輸入框／可編輯區時不觸發；只認使用者親手按的鍵 ----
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
    // 面板開著時 Esc 關面板（同反白浮層：不攔預設、不停止傳遞）
    if (panelEl && (e.key === 'Escape' || e.key === 'Esc')) { closePanel('esc'); return; }
    if (e.repeat === true) return;   // 按住不放的自動重複不算（否則會連續切換）
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyA' && String(e.key || '').toLowerCase() !== 'a') return;
    if (!decision.active) return;
    if (isWriteHost(e.target) || isWriteHost(doc.activeElement)) return;   // 在寫作面板裡按的 Alt+A（第六階段修訂 9）
    if (isEditable(e.target) || isEditable(doc.activeElement)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    toggle('key');
  }

  // ---- 載入時：連續翻譯清單裡的接著翻；開了自動翻譯才抽樣讀文字（前 10 段過半已是目標語言就不翻）----
  function samplePage() {
    const root = scopeRoot();
    if (!root) return { total: 0, target: 0 };
    const w = view().webpage;
    let total = 0;
    let target = 0;
    for (const c of collectParas(root.el, root)) {
      if (total >= WEB_SAMPLE_PARAS) break;
      if (c.ph) continue;   // 提示字不算進抽樣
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
      // 內容可能還沒載入：等整頁載入完再看一次（只補一次）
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
  // 最上層和每個框架各跑一份腳本、各自向本機伺服器送翻；最上層只負責「要不要翻、怎麼顯示」：寫在 GM 儲存的工作階段紀錄裡。
  // 框架靠 postMessage 拿到 sid（只是位址），之後每秒讀那筆紀錄照做；訊息與紀錄都不帶通行碼、內文、網址。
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

  // 沒有刪除儲存值的權限：清掉＝寫成空字串（原本就沒有的不寫，不多留一個鍵）
  function clearStored(k) {
    if (readStored(k, '') !== '') writeStored(k, '');
  }

  function isTopWin(w) {
    return !!w && (w === topWin || (realTop !== null && w === realTop));
  }

  // == 最上層 ==
  function sessWrite(on) {
    tf.on = on;
    tf.seq++;
    tf.beatAt = Date.now();
    writeStored(frameSessKey(tf.sid), toJson({ origin: location.origin, on, mode: view().displayMode, seq: tf.seq, ts: tf.beatAt }));
  }

  function sessForget(sid) {
    clearStored(frameSessKey(sid));
    for (let n = 1; n <= FRAME_MAX; n++) clearStored(frameStatKey(sid, n));
  }

  // 工作階段索引：加上（或拿掉）自己，順手清掉超過 1 天的舊紀錄（那個分頁的紀錄還在更新就留著）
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

  // 有框架拿到 sid 了：開（或重開）工作階段。沒有框架的網頁不產生 sid、不寫任何儲存值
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

  // 開始翻譯＝新的一輪：框架的狀態（含累計字數）清掉、紀錄寫成開著，再請現有的框架打一次招呼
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

  // 還原、停下：紀錄寫成關著（框架讀到就還原）
  function sessEnd() {
    if (frame) return;
    if (tf.timer !== null) { clearTimeout(tf.timer); tf.timer = null; }
    if (tf.sid && tf.on) sessWrite(false);
  }

  // 顯示方式換了：紀錄跟著換（seq 加一）
  function sessMode() {
    if (!frame && tf.sid && tf.on) sessWrite(true);
  }

  // 每 5 秒：滿 30 秒更新一次 ts（框架靠它知道最上層還在）；看框架回報的狀態，有沒翻完的提示一次（只有序號與狀態代碼）
  // 兩次寫 ts 隔太久（計時器被延遲：分頁在背景、電腦睡眠）或時鐘往回撥：框架可能已經讀到過期的 ts、自己還原並停止輪詢了，
  // 而它停下來之後只聽訊息 → 寫完新的 ts 再請框架打一次招呼（pingFrames）。還跟著的框架收到同一個 sid 不會有動作；
  // 工作階段已經結束（顯示原文、停下）時這個計時器不在跑，不會發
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
      sessTick();
    }, 'web-frame-beat'), FRAME_STAT_POLL_MS);
  }

  function sameTop(w) {
    return w === win || w === topWin || (realWin !== null && w === realWin);
  }

  // 這個視窗是這一頁底下的框架（含框架裡的框架），而且還在
  function frameAlive(w) {
    try { return !!w && w.closed !== true && !sameTop(w) && sameTop(w.top); } catch (_) { return false; }
  }

  // 直接放在這份文件裡的框架：量它的 <iframe>（寬高都要 ≥ 40px）；找不到元素的（框架裡的框架、shadow root 裡的）由框架自己量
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

  // 把 sid 和序號交給這個框架（只送到它打招呼時的來源）。已經給過的再給一次同樣的；已離開的框架讓出序號。
  // caps＝這個框架在招呼裡宣告的選配能力（舊版框架不帶＝空陣列）：記在 it.caps，要用某項能力前先看 frameCapsHas(it.caps, 名稱)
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
      // 這個框架由它自己那份腳本翻：先前若把它當成沒有網址的同源框架收進來（或列為候選），下一輪變動處理時放掉（frameProbe 不再認它）
      if ((frameDocs.size || frameCands.size) && state === 'on' && !halted && mutTimer === null) {
        mutTimer = setTimeout(g(mutationTick, 'web-mutation'), WEB_MUTATION_DEBOUNCE_MS);
      }
    }
    if (caps.length > 0) it.caps = caps;
    sessEnsure();
    const sid = tf.sid;
    const send = () => { try { src.postMessage(frameMsg('sid', sid, it.n), isWebOrigin(origin) ? origin : '*'); } catch (_) { /* 忽略 */ } };
    send();
    // 框架收到 sid 會去讀工作階段紀錄，讀不到「開著」就不啟動、之後也不會再問。紀錄可能是剛剛才寫的（翻譯是使用者後來才按的），
    // 而油猴的儲存值傳到別的框架會慢一拍 → 同一個 sid 隔一下再送幾次（已啟動的框架收到同一個 sid 不會有動作）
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

  // 框架打招呼：這一頁正在翻才回（沒在翻就不回，框架繼續睡）。來源一定要是這一頁底下的框架視窗。
  // 同源框架打招呼時順便在 <html> 標上 topId（框架裡按 Alt+A 要用；沒有同源框架的網頁不標）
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

  // 在 <html> 標上這一頁的 topId（第一次才產生）；網頁拿掉或改掉了就照記憶體裡的再標一次
  function markTop() {
    if (!topId) topId = randomHex();
    try {
      const el = doc.documentElement;
      if (el && el.getAttribute(FRAME_TOP_ATTR) !== topId) el.setAttribute(FRAME_TOP_ATTR, topId);
    } catch (_) { /* 忽略 */ }
  }

  // 直接放在這份文件裡的框架：量它的 <iframe> 佔不佔視窗一半以上；找不到元素的（框架裡的框架、shadow root 裡的）由框架自己量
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

  // 同源大框架裡按了 Alt+A（frame-toggle）：來源是這一頁底下活著的同源框架、夠大、這個 nonce 沒收過，才去核對 GM 儲存裡的憑證。
  // 憑證是框架剛寫的，傳到這裡可能慢一拍（見 GM 儲存跨框架慢一拍的坑）：讀不到就照交 sid 的重送間隔（FRAME_SID_RESEND_MS）再讀幾次，
  // 整頁只有一個計時器；等的清單最多 FRAME_MAX 筆（網頁灌假訊息不會累積計時器）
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
    // 新的一筆從頭排重讀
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
      // 等不到：放棄這幾筆（憑證若之後才到、還在儲存裡，先清掉，不留給之後的重放）
      const proof = parseFrameToggle(readStored(FRAME_TOGGLE_PREFIX + topId, ''));
      if (proof && toggleWait.some((x) => x.nonce === proof.nonce)) clearStored(FRAME_TOGGLE_PREFIX + topId);
      diag('web-frame', { toggle: false, why: 'no-proof', n: toggleWait.length });
      toggleWait = [];
      toggleStep = 0;
    }, 'web-frame-toggle'), FRAME_SID_RESEND_MS[toggleStep] - prev);
  }

  // 讀一次憑證：對得上等著的某一筆 → 清掉憑證、清空等的清單、照最上層自己的 Alt+A 切換（回 true）
  function toggleCheck() {
    if (dead || !toggleWait.length) return false;
    const key = FRAME_TOGGLE_PREFIX + topId;
    const raw = readStored(key, '');
    const proof = parseFrameToggle(raw);
    if (!proof || proof.topId !== topId) return false;
    if (!frameToggleFresh(proof, Date.now())) {
      // 過期（同步太慢、或網頁拿舊號碼重放）：永遠不認，清掉不留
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

  // 請現有的框架（含框架裡的框架，最多 60 個、3 層）再打一次招呼
  function pingFrames() {
    const seen = new Set();
    const post = (w) => {
      if (!w || seen.has(w) || seen.size >= 60) return false;
      seen.add(w);
      try { w.postMessage(frameMsg('ping'), '*'); } catch (_) { /* 忽略 */ }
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

  // 離開這一頁：紀錄清掉（框架讀不到就還原）；從上一頁／下一頁快取回來而且還在翻：重新寫上、請框架再打招呼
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

  // == 框架 ==
  // 這個序號這一輪的字數預算：接著前一個佔用者的累計（框架換了文件、或別的框架接手同一個序號都算在一起）；還原、換頁不歸零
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

  // 回報狀態給最上層（只有狀態、代碼、累計字數）。不給參數＝狀態不變、只更新字數。最上層模式什麼都不做
  function frameNote(st, code) {
    if (!fs || !fs.id) return;
    if (st === undefined) statWrite(fs.st, fs.code);
    else statWrite(st, code || '');
  }

  // 我佔的序號現在是誰的：'mine'｜'other'（別的框架佔走了）｜'none'（被最上層清掉＝新的一輪）
  function frameSlot() {
    const s = parseFrameStat(readStored(frameStatKey(fs.sid, fs.n), ''));
    if (!s) return 'none';
    return s.id === fs.id ? 'mine' : 'other';
  }

  // 開始跟著一個工作階段（呼叫前已確認那筆紀錄開著、來源對得上）
  function frameFollow(sid, n, origin) {
    if (fs.following && fs.sid === sid) return;
    if (fs.following) frameStop('switch');
    fs.sid = sid;
    fs.n = n;
    fs.origin = origin;
    fs.following = true;
    frameTick();
  }

  // 不跟了：還原、停止輪詢（之後最上層再開始翻譯，會再送一次 sid 過來）。序號還是自己的才寫最後的狀態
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

  // 每秒讀一次紀錄：關了、過期、來源不對 → 還原並停止；序號被別的框架佔走 → 還原並停止；
  // 狀態被清掉（最上層開始新的一輪）→ 還原後重新佔位、重讀設定再開始；顯示方式換了 → 就地切換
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
      // 太小的框架不翻（最上層量不到的框架靠這裡擋）；文件還沒準備好就下一秒再看
      if (!frameSizeOk(win.innerWidth, win.innerHeight)) { frameStop('small'); return; }
      if (doc.readyState !== 'loading' && doc.body) frameClaim(sess);
    } else if (sess.mode !== fs.mode) {
      frameMode(sess.mode);
    }
    if (fs.following) fs.timer = setTimeout(g(frameTick, 'web-frame-tick'), FRAME_POLL_MS);
  }

  // 佔住序號（寫上自己的隨機值；同一個序號同時只有一個框架在翻）、接著前一個佔用者的字數，然後開始
  function frameClaim(sess) {
    const prev = parseFrameStat(readStored(frameStatKey(fs.sid, fs.n), ''));
    fs.id = randomHex();
    fs.mode = sess.mode;
    budget = frameBudget(prev ? prev.used : 0);
    pausedNotified = false;
    liveView = null;   // 每一輪重讀設定（最上層可能剛換了目標語言）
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

  // 啟動後最上層再送 sid 來（上次還原之後又開始翻譯）：一樣要是最上層視窗送的、紀錄確實開著才跟
  function onFrameSid(e) {
    if (!fs || !e || !isTopWin(e.source)) return;
    const m = frameMsgOf(e.data);
    if (!m || m.type !== 'sid') return;
    const origin = frameTopOrigin(location.ancestorOrigins, e.origin);
    if (!origin || !frameSessionLive(parseFrameSession(readStored(frameSessKey(m.sid), '')), origin, Date.now())) return;
    frameFollow(m.sid, m.n, origin);
  }

  // 同源大框架（startFrameExtras 判定夠大後呼叫）：開始聽 Alt+A，轉給最上層
  function setFrameLarge() {
    if (!fs || frameKeyOn) return;
    frameKeyOn = true;
    listen(idleListeners, win, 'keydown', onFrameKey, true);
  }

  // 框架裡按 Alt+A：條件同最上層的 Alt+A（使用者親手按、不連發、不在輸入框／寫作面板），另外要現在仍是同源大框架、
  // 自己的網站沒被停用、最上層 <html> 有標 topId（沒有＝最上層是舊版或沒在聽：不攔，按鍵照瀏覽器原本的）。
  // 憑證寫進 GM 儲存，再把同一個 nonce 只送給同源的最上層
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
    try { t.win.postMessage(frameMsg('toggle', nonce), t.origin); } catch (_) { /* 忽略 */ }
    diag('web-frame', { toggle: 'sent' });
  }

  // ---- 啟動（閒置）：只讀快照、掛球、聽按鍵／全螢幕／視窗大小 ----
  diag('web-init', { ball: decision.showBall, reason: decision.reason, cache: readStored(SETTINGS_CACHE_KEY, '') !== '', frame: !!frame });
  if (frame) {
    // 框架模式：只聽最上層的訊息、跟著工作階段；其餘（球、自動翻譯）都不掛（同源大框架的 Alt+A 由 setFrameLarge 另外掛）。
    // 同源大框架不帶工作階段啟動（FRAME_NULL_SID）：先待命，等最上層開始翻譯送 sid 來
    listen(idleListeners, win, 'message', onFrameSid);
    if (frame.sid !== FRAME_NULL_SID) g(() => frameFollow(frame.sid, frame.n, frame.origin), 'web-frame-start')();
  } else if (decision.active || decision.showBall) {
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

  // 反白翻譯讀原文用（修訂 5）：這個文字節點換過字、目前值還是我們寫的 → 原文；否則 null
  function sourceText(node) {
    const r = node ? owned.get(node) : null;
    return r && String(node.nodeValue || '') === r.written ? r.orig : null;
  }

  return {
    toggle: g(toggle, 'web-toggle'),
    isDead: () => dead,
    state: () => state,
    setSitePlayerOpen: g(setSitePlayerOpen, 'web-site-player'),
    setFrameLarge: g(setFrameLarge, 'web-frame-large'),
    sourceText: (node) => (dead ? null : sourceText(node)),
    hasOwned: () => !dead && owned.size > 0,
    // 圖片模組（翻譯畫面上的圖）晚綁定：startBrowser 在圖片模組啟動前交一個取用函式
    bindImage: (getImage) => { imageOf = typeof getImage === 'function' ? getImage : null; },
    tip: g((key) => showBubble(key), 'web-tip'),   // 選單觸發的提示（懸浮球旁的小提示；沒有球就不顯示）
  };
}

// ===========================================================================
// 反白翻譯（選取文字 → 小圖示 → 浮層；plans/imt-lite-m4-selection.md 第 2 批與「審查後修訂」）
// ===========================================================================
// 點圖示才讀設定（每次）重判，通過才送選取文字與所在段落；快照說停用時這頁只重讀一次（修訂 3）。請求有序號，舊的作廢。

const SELECTION_HOST_ID = 'yakuru-selection';
const SEL_ICON_PX = 24;
const SEL_PANEL_MAX_W = 360;
const SEL_HOVER_MS = 300;                  // hover 觸發：游標停在圖示上多久才送
const SEL_HOST_READD_MAX = 3;              // 宿主被網頁移除時最多補回幾次
const SEL_PARA_SCAN_MAX = 20000;           // 擷取段落文字最多讀幾個字元（太大的容器不整塊讀）
// 對話框裡掛宿主時避開的「點了會有動作」的元素（另有 a[href]、onclick、cursor:pointer；plans/yakuru-sel-dialog.md）
const SEL_ACTION_TAGS = new Set(['BUTTON', 'LABEL', 'SUMMARY', 'SELECT', 'INPUT', 'TEXTAREA']);
const SEL_HOST_STOP_EVENTS = ['click', 'dblclick', 'auxclick', 'contextmenu'];   // 搬進對話框期間到宿主就不再冒泡的事件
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
  '.fb{margin-top:6px;font-size:12px;color:#777;overflow-wrap:anywhere;}',   // 暫時改用別的引擎的提示
  '.senses{margin-top:6px;}',
  '.sense{margin:2px 0;font-size:13px;overflow-wrap:anywhere;}',
  '.pos{color:#777;margin-right:.5em;}',
  '.loading{display:flex;align-items:center;gap:8px;color:#666;}',
  '.spin{box-sizing:border-box;width:14px;height:14px;border-radius:50%;border:2px solid rgba(0,0,0,.15);border-top-color:#7c3aed;animation:imt-sel-spin 1s linear infinite;}',
  '@keyframes imt-sel-spin{to{transform:rotate(360deg);}}',
  '.part .spin{display:inline-block;width:11px;height:11px;margin-left:6px;vertical-align:-1px;}',   // 半截譯文尾端的等待標記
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

// web：網頁翻譯模組（僅譯文模式原地換過字的節點可讀回原文；沒有＝照舊讀畫面上的字）
function startSelection(diag, loaderHost, web) {
  // ---- document-start 先留住會用到的內建函式（網頁的程式之後才執行，改不到這些參照）----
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
  } catch (_) { /* 沒有剪貼簿 API：複製時退回 execCommand */ }
  const execCmd = typeof doc.execCommand === 'function' ? doc.execCommand : null;
  const computed = (el) => {
    try { return el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null; } catch (_) { return null; }
  };
  // 瀏覽器自己的「看不看得到」（Edge／Chrome 105+）；只當輔助訊號，沒有就只靠自己的判斷
  let checkVis = null;
  try {
    const f = typeof Element !== 'undefined' && Element.prototype ? Element.prototype.checkVisibility : null;
    checkVis = typeof f === 'function' ? f : null;
  } catch (_) { checkVis = null; }

  // ---- 狀態 ----
  let cacheView = selectionCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 閒置時只看快照；觸發時換成伺服器的設定
  let dead = false;
  let phase = 'idle';                // idle｜icon（只有圖示）｜panel（浮層開著）
  let pending = null;                // 目前的選取：{ text, anchor（共同祖先節點）, start: { node, offset }（起點）, langHint, rect: { all, last }, href }
  let lastKey = '';                  // 圖示對應的選取（同一個選取不重畫）
  let lastDirectKey = '';            // direct 模式最後送過的選取（同一個選取不重送）
  let seq = 0;                       // 請求序號：關閉、新選取、換頁都加一；回應對不上就丟
  let inflight = null;
  let openHref = '';
  let pressingSelf = false;          // 游標按在圖示／浮層上（這期間 selectionchange 不收任何東西）
  let hoverTimer = null;
  let recheckDone = false;           // 快照說停用時，這一頁只重讀一次設定
  let sitePlayerOpen = false;
  let resultText = '';               // 浮層上的譯文（複製用）
  let panelAt = null;                // 浮層目前的位置：{ left, top }（選取沒了／捲出畫面時，從這裡夾回可視範圍）
  let scrollFn = null;               // 圖示顯示期間才掛的 scroll 監聽（收掉就移除）
  let reqStart = null;               // 這次請求觸發時的選取起點 { node, offset }（浮層重擺時比對用）
  let stream = null;                 // 進行中的交件／取件（startStream 的 s）；不是目前的就停
  let legacyOnly = false;            // 這一頁交件端點回過 404／405（伺服器是舊的）→ 之後都用舊端點
  const listeners = [];
  // 宿主（第一次要顯示時才建）
  let host = null;
  let rootEl = null;
  let iconEl = null;
  let panelEl = null;
  let bodyEl = null;
  let actionsEl = null;
  let noteEl = null;
  let copyEl = null;
  let hostReadds = 0;
  // 對話框類容器（plans/yakuru-sel-dialog.md）：選取在「點外面就關」的小視窗裡時，宿主搬進那個容器（top layer），關掉就搬回 <html>
  let hostHome = null;               // 宿主目前掛在哪個父節點（容器或容器的 shadow root）；null＝<html>
  let homeFresh = false;             // 剛搬進去：顯示前看一次有沒有被畫出來
  const homeBan = new WeakSet();     // 不再搬進去的父節點（開不了 popover、沒被畫出來、宿主被網站從裡面拿掉）

  function uiLang() { return pickUiLang(cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }

  // 例外一律收在這裡：記一行、拿掉自己的東西、反白翻譯停到重新整理（不影響字幕、網頁翻譯與載入器）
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
    try { stopStream(true); } catch (_) { /* 忽略 */ }
    try { if (inflight && typeof inflight.abort === 'function') inflight.abort(); } catch (_) { /* 忽略 */ }
    inflight = null;
    if (hoverTimer !== null) clearTimeout(hoverTimer);
    hoverTimer = null;
    for (const [target, type, fn, opts] of listeners.splice(0)) {
      try { target.removeEventListener(type, fn, opts); } catch (_) { /* 忽略 */ }
    }
    try { if (host) host.remove(); } catch (_) { /* 忽略 */ }
    host = null;
  }

  function listen(target, type, fn, opts) {
    const h = g(fn, `sel-${type}`);
    target.addEventListener(type, h, opts);
    listeners.push([target, type, h, opts]);
  }

  // ---- 請求（同網頁翻譯）----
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
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { /* 忽略 */ }
  }

  // 停掉交件／取件；cancel 且已有編號 → 盡力送一次取消。還沒編號時中止交件即可（伺服器自己撤銷）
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

  // ---- 選取範圍 ----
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
    if (src) return { range, raw: src.text, orig: true, partial: src.partial };
    return { range, raw };
  }

  // ---- 僅譯文模式換過字的節點：讀原文（plans/imt-lite-web-redesign.md 核心 5、修訂 5）----
  function webSource(node) {
    try { return web && typeof web.sourceText === 'function' ? web.sourceText(node) : null; } catch (_) { return null; }
  }

  // 選取範圍裡有「整個被選到、換過字」的文字節點時，那些節點改用原文組成送翻文字（只選到一部分的照畫面上選到的字，
  // 不做原文對位）；不同區塊之間換行。範圍裡沒有換過字的節點 → null（照舊用 Selection.toString()）。
  // 回 { text, partial }：partial＝只選到一部分的換過字節點（上下文那裡也照畫面上的字）
  function sourceOfRange(range) {
    try { if (!web || typeof web.hasOwned !== 'function' || !web.hasOwned()) return null; } catch (_) { return null; }
    const list = textNodesOfRange(range);
    if (!list) return null;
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

  function blockOf(node) {
    for (let n = node.parentNode; n && n.nodeType === 1; n = parentOf(n)) {
      const tag = tagOf(n);
      if (WEB_BLOCK_TAGS.has(tag) || WEB_LIST_TAGS.has(tag) || n === doc.body) return n;
    }
    return null;
  }

  // 範圍裡看得到的文字節點（依文件順序）與各自選到的區間 [from, to)；太多（超過 SEL_PARA_SCAN_MAX 個）或讀不懂 → null。
  // 看不到的（和蒐集上下文同一套：skipForContext、visibility、收合的 <details> 只有 <summary>）不收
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
    // 邊界 → [索引, 位移]：起點取邊界之後第一個文字節點，終點取邊界之前最後一個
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

  function elementOf(node) {
    if (!node) return null;
    return node.nodeType === 1 ? node : node.parentNode;
  }

  function parentOf(n) {
    const p = n.parentNode;
    return p && p.nodeType === 11 ? (p.host || null) : p;   // 網頁自己的 shadow root → 它的宿主
  }

  // 不該觸發的地方：表單與可編輯區 → 'editable'；自己的節點、播放器 → 'own'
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
      if (id === BALL_ID || id === LAYER_ID || id === SELECTION_HOST_ID || id === INPUT_HOST_ID || id === WRITE_HOST_ID || id === IMAGE_HOST_ID || id === LIVE_HOST_ID || id === 'dv-web-player') return 'own';
      n = parentOf(n);
    }
    return '';
  }

  // 焦點在輸入框裡（Chrome 的輸入框選取，getSelection 的範圍落在輸入框外面）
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

  function rectOf(range) {
    let all = null;
    let last = null;
    try { all = range.getBoundingClientRect(); } catch (_) { all = null; }
    try {
      const list = typeof range.getClientRects === 'function' ? range.getClientRects() : null;
      if (list && list.length) last = list[list.length - 1];
    } catch (_) { last = null; }
    return { all: boxOf(all || last), last: boxOf(last || all) };
  }

  // 段落文字：只收看得到的字（寧可少送）；visibility:hidden 逐文字節點看（後代可設回 visible）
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

  // 這個元素連同子樹都看不到、後代無法覆寫的條件（visibility 不在這裡：會繼承、可覆寫）
  function hiddenEl(n) {
    if (attrOfEl(n, 'hidden') !== null || attrOfEl(n, 'aria-hidden') === 'true' || attrOfEl(n, 'inert') !== null) return true;
    const cs = computed(n);
    // visibility:collapse 也算（Firefox 的 flex 項目會整個移出排版，後代設回 visible 也不顯示）；hidden 不在這裡
    if (cs && (cs.display === 'none' || cs.contentVisibility === 'hidden' || cs.visibility === 'collapse')) return true;
    if (checkVis && !(cs && cs.display === 'contents')) {   // display:contents 沒有方框，checkVisibility 一律 false：不採信
      let seen = true;
      try { seen = checkVis.call(n) !== false; } catch (_) { seen = true; }   // 預設選項：不看 visibility（理由同上）
      if (!seen) return true;
    }
    return false;
  }

  // 元素自己的計算後 visibility 是 hidden／collapse（計算值已含繼承與覆寫：只看這一層，不逐層往上判）
  function visHidden(el) {
    const cs = el && el.nodeType === 1 ? computed(el) : null;
    return !!(cs && (cs.visibility === 'hidden' || cs.visibility === 'collapse'));
  }

  // 蒐集上下文時選取處與每一層祖先都要看得到（讀設定期間被收合或藏起來 → 不送）；收合的 <details> 只有 <summary> 看得到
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

  // 收合的 <details>（沒有 open）：只有第一個直接子元素 <summary> 看得到，其他子節點（含文字節點）都不收
  function visibleKids(n, tag) {
    const kids = n.childNodes || [];
    if (tag !== 'DETAILS' || attrOfEl(n, 'open') !== null) return kids;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].nodeType === 1 && tagOf(kids[i]) === 'SUMMARY') return [kids[i]];
    }
    return [];
  }

  // 回 { text, offset }：offset＝選取起點在 text 裡的位移；不在收進來的文字裡 → -1。
  // 僅譯文模式換過字的節點用原文（partial 裡的＝選取只選到一部分的節點，照畫面上的字，和送翻文字一致）
  function paraTextOf(node, at, partial) {
    const want = at && at.node && Number.isInteger(at.offset) && at.offset >= 0 ? at : null;
    const start = elementOf(node);
    let root = start;
    for (let n = start, depth = 0; n && n.nodeType === 1 && depth < 256; depth++, n = n.parentNode) {
      if (n === doc.body || n === doc.documentElement) break;
      if (WEB_BLOCK_TAGS.has(tagOf(n))) { root = n; break; }
    }
    if (!root) return { text: '', offset: want ? -1 : undefined };
    const MARK = noProto();   // 起點是元素時：放在它的第 startOffset 個子節點前面的記號
    const parts = [];
    let total = 0;
    let offset = -1;
    let visEl = null;      // 上一個文字節點的父元素與它的 visibility（相鄰文字節點常同一個父元素，不重算）
    let visOff = false;
    const stack = [root];
    while (stack.length && total < SEL_PARA_SCAN_MAX) {
      const n = stack.pop();
      if (n === MARK) { if (offset === -1) offset = total; continue; }
      if (n.nodeType === 3) {
        // visibility 逐文字節點看它父元素的計算值：visibility:hidden 的元素照樣走進去，裡面設回 visible 的字要收
        if (n.parentNode !== visEl) { visEl = n.parentNode; visOff = visHidden(visEl); }
        if (visOff) continue;
        const o = partial && partial.has(n) ? null : webSource(n);
        const s = o !== null ? o : String(n.nodeValue || '');
        if (want && n === want.node && offset === -1) offset = total + Math.min(want.offset, s.length);
        parts.push(s);
        total += s.length;
        continue;
      }
      if (n.nodeType !== 1) continue;
      const tag = tagOf(n);
      if (tag === 'BR') {
        // 和文字節點同一套：看父元素的計算後 visibility；看不到的 <br> 不補空白、不算進位移
        if (n.parentNode !== visEl) { visEl = n.parentNode; visOff = visHidden(visEl); }
        if (!visOff) { parts.push(' '); total += 1; }
        continue;
      }
      if (n !== root && skipForContext(n, tag)) continue;
      const kids = visibleKids(n, tag);
      // 收合的 <details> 子節點被濾掉時索引對不上：不放記號（找不到起點 → 不送上下文）
      const markAt = want && n === want.node && kids === n.childNodes ? Math.min(want.offset, kids.length) : -1;
      if (markAt === kids.length) stack.push(MARK);
      for (let i = kids.length - 1; i >= 0; i--) {
        stack.push(kids[i]);
        if (i === markAt) stack.push(MARK);
      }
    }
    return { text: parts.join(''), offset: want ? offset : undefined };
  }

  // ---- 宿主：圖示與浮層共用一個 closed shadow root ----
  function ensureHost() {
    if (host) {
      if (host.isConnected === false && doc.documentElement) {
        if (homeEvicted()) return true;   // 跟著容器一起被拿掉：回 <html>，不算補回額度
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
    icon.setAttribute('tabindex', '0');   // 鍵盤使用者可 Tab 到；Enter／空白鍵觸發（onIconKey）
    const panel = doc.createElement('div');
    panel.className = 'panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('tabindex', '-1');   // 用鍵盤觸發時把焦點接過來（不進 Tab 順序）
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
    // 按下去不讓頁面上的選取收合（審查後修訂第 1 條）：圖示與按鈕的 pointerdown／mousedown 一律 preventDefault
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
    // 搬進對話框期間：點擊類事件到宿主這一層就不再往上冒泡（網站掛在選取元素／祖先上的點擊處理不會被觸發）；
    // 捕獲階段照樣看得到、pointer／mouse 不擋；宿主在 <html> 底下時什麼都不做
    for (const type of SEL_HOST_STOP_EVENTS) listen(h, type, keepClickInside);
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

  // ---- 對話框類容器：宿主搬進去／搬回來（plans/yakuru-sel-dialog.md A–D）----
  // 這個元素是不是對話框類容器：回 kind（dialog｜popover｜role｜modal），不是 → ''
  function dialogKind(n) {
    const tag = tagOf(n);
    if (tag === 'HTML' || tag === 'BODY') return '';
    if (tag === 'DIALOG' && attrOfEl(n, 'open') !== null) return 'dialog';
    if (attrOfEl(n, 'popover') !== null) {
      let open = false;
      try { open = typeof n.matches === 'function' && n.matches(':popover-open') === true; } catch (_) { open = false; }
      if (open) return 'popover';
    }
    const role = String(attrOfEl(n, 'role') || '').toLowerCase();
    if (role === 'dialog' || role === 'alertdialog') return 'role';
    if (attrOfEl(n, 'aria-modal') === 'true') return 'modal';
    return '';
  }

  // 點了會有動作的元素（連結、按鈕、可點的卡片…）：宿主不放進它裡面，免得點圖示時觸發它（計畫「Edge 驗收後修訂」）
  function actsOnClick(n) {
    const tag = tagOf(n);
    if (tag === 'A' && attrOfEl(n, 'href') !== null) return true;
    if (SEL_ACTION_TAGS.has(tag)) return true;
    if (SEL_ACTION_ROLES.has(String(attrOfEl(n, 'role') || '').toLowerCase())) return true;
    if (attrOfEl(n, 'onclick') !== null) return true;
    const cs = computed(n);
    return !!cs && cs.cursor === 'pointer';
  }

  // 選取在對話框類容器 C 裡 → { parent（要 appendChild 的父節點）, kind（C 的種類）}。parent＝選取的共同祖先元素 E；
  // E 到 C（不含 C）之間有點了會有動作的元素 → 最靠近 C 的那一個的上一層；E 就是 C → C。
  // （role=dialog 那一層不一定是網站認定的「裡面」，選字的地方一定是：點圖示的事件沿著它冒泡＝點在選取那裡）
  // 不在容器裡、或往上走（一路到 <html>）經過網站的 closed shadow root → null（宿主在那裡面時 window 上的監聽認不出點的是自己）
  function dialogHomeOf(node) {
    let found = null;
    let act = null;   // E 到 C 之間最靠近 C 的「會有動作」的元素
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
        if (kind) found = { parent: act ? act.parentNode : start, kind };
        else if (actsOnClick(n)) act = n;
      }
      n = n.parentNode;
    }
    return found && found.parent ? found : null;
  }

  function popoverOpen() {
    try { return typeof host.matches === 'function' && host.matches(':popover-open') === true; } catch (_) { return false; }
  }

  // 無條件還原：關掉 popover、拿掉屬性、不在 <html> 底下就放回去
  function homeReset() {
    try { if (typeof host.hidePopover === 'function') host.hidePopover(); } catch (_) { /* 沒開或不支援 */ }
    host.removeAttribute('popover');
    if (host.parentNode !== doc.documentElement && doc.documentElement) doc.documentElement.appendChild(host);
    hostHome = null;
    homeFresh = false;
  }

  // 宿主在容器裡時被拿掉（跟著容器、或被容器裡的網站程式拿掉）→ 回 <html>（不算補回額度）；
  // 容器自己還在＝網站的重繪會清掉陌生子節點 → 這個容器之後不再搬進去
  function homeEvicted() {
    if (!host || hostHome === null || host.isConnected !== false) return false;
    const banned = hostHome.isConnected !== false;
    if (banned) homeBan.add(hostHome);
    homeReset();
    diag('sel-host', { action: 'evicted', banned });
    return true;
  }

  function homeBack() {
    if (!host || homeEvicted()) return;
    if (hostHome === null && attrOfEl(host, 'popover') === null) return;
    homeReset();
    diag('sel-host', { action: 'back' });
  }

  // 搬進 home.parent 並放到 top layer（popover="manual"＋showPopover）；成功＝沒丟例外而且 :popover-open 成立
  function homeHost(home) {
    const p = home ? home.parent : null;
    if (!p || homeBan.has(p) || typeof host.showPopover !== 'function') { homeBack(); return; }
    if (hostHome === p && host.isConnected !== false && host.parentNode === p && popoverOpen()) return;
    hostHome = p;   // 先記目的地：後面任何一步失敗都走同一條還原
    let ok = false;
    try {
      p.appendChild(host);
      host.setAttribute('popover', 'manual');
      host.showPopover();
      ok = popoverOpen();
    } catch (_) { ok = false; }
    if (ok) {
      homeFresh = true;
      diag('sel-host', { action: 'into', kind: home.kind });
      return;
    }
    homeBan.add(p);
    homeReset();
    diag('sel-host', { action: 'refused' });
  }

  // 依選取所在決定宿主掛哪裡；剛搬進去但沒被畫出來（容器沒把它排進版面）→ 不再搬進這個容器、回 <html>
  function homeFor(anchor) {
    homeEvicted();
    homeHost(dialogHomeOf(anchor));
    if (!homeFresh) return;
    homeFresh = false;
    let boxes = 1;
    try { boxes = typeof host.getClientRects === 'function' ? host.getClientRects().length : 1; } catch (_) { boxes = 1; }
    if (boxes === 0) {
      homeBan.add(hostHome);
      homeBack();
    }
  }

  function keepClickInside(e) {
    if (hostHome !== null && e && typeof e.stopPropagation === 'function') e.stopPropagation();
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

  // 事件是不是發生在宿主（或裡面）：closed shadow root 會把目標改成宿主，所以看 composedPath
  function fromSelf(e) {
    if (!host || !e) return false;
    try {
      if (typeof e.composedPath === 'function') {
        const path = e.composedPath();
        if (path && typeof path.length === 'number') {
          for (let i = 0; i < path.length; i++) if (path[i] === host) return true;
        }
      }
    } catch (_) { /* 退回看 target */ }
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
    homeFor(pending.anchor);
    phase = 'icon';
    openHref = location.href;
    panelEl.classList.remove('show');
    placeIcon(pending.rect.last);
    iconEl.classList.add('show');
    watchScroll();
    diag('sel-icon', { chars: pending.text.length, trigger: cacheView.trigger });
  }

  // ---- 捲動：圖示顯示期間才聽（capture＋passive，內層捲動容器也收得到）----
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
      try { win.removeEventListener('scroll', fn, SCROLL_OPTS); } catch (_) { /* 忽略 */ }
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

  // 用目前的選取重新定位圖示：不在可視範圍或換了字 → 先藏（不收）；選取沒了由 selectionchange 收。
  // 文字相同位置換了（尋找下一個）：起點與錨點換成目前的
  function repositionIcon() {
    if (phase !== 'icon' || !pending || !iconEl) return;
    const cur = currentSelection();
    if (!cur) return;
    if (normalizeSelectionText(cur.raw) !== pending.text) { hideIcon(); return; }
    const r = cur.range;
    pending.anchor = r.commonAncestorContainer;
    pending.start = { node: r.startContainer, offset: r.startOffset };
    pending.langHint = langOf(r.commonAncestorContainer) || attrOfEl(doc.documentElement, 'lang') || '';
    homeFor(pending.anchor);   // 選取被搬出／搬進對話框（尋找下一個）時跟著
    const rect = rectOf(r);
    pending.rect = rect;
    const a = rect.all;
    if (!(a.bottom > 0 && a.top < viewH() && a.right > 0 && a.left < viewW())) { hideIcon(); return; }
    placeIcon(rect.last);
    iconEl.classList.add('show');
  }

  // 目前的選取還是這次請求的那一個（同起點）且在可視範圍內 → 它的矩形，否則 null
  function liveSelectionRect() {
    if (!pending || !reqStart) return null;
    const cur = currentSelection();
    if (!cur || normalizeSelectionText(cur.raw) !== pending.text) return null;
    if (cur.range.startContainer !== reqStart.node || cur.range.startOffset !== reqStart.offset) return null;
    const a = rectOf(cur.range).all;
    return a.bottom > 0 && a.top < viewH() && a.right > 0 && a.left < viewW() ? a : null;
  }

  // 浮層位置：開啟時用存的選取矩形；尺寸確定時選取還在畫面上就重擺一次，否則留在原位只夾回可視範圍。
  // 開著期間不聽 scroll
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
    const m = 8;   // 與 selectionAnchorPos 的預設留邊相同
    const clamp = (v, lo, hi) => Math.round(Math.min(Math.max(v, lo), Math.max(lo, hi)));
    place(panelEl, { left: clamp(panelAt.left, m, viewW() - w - m), top: clamp(panelAt.top, m, viewH() - h - m) });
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
    box.appendChild(el('span', '', t('selLoading', uiLang())));
    bodyEl.appendChild(box);
    actionsEl.className = 'actions off';
    noteEl.textContent = '';
    openPanel();
    placePanel(true);   // 開啟：位置在這時決定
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

  // note：Claude Code 無法使用、伺服器暫時改用別的引擎時的提示鍵（譯文下面一行小字；沒有＝null）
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

  // 半截譯文（還沒驗過）：只用 textContent、與最終譯文同一個容器，完成前不出現複製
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

  // ---- 關閉：作廢在飛的請求、收掉圖示與浮層 ----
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
    homeBack();   // 關掉就回 <html>：容器之後被網站移除時宿主不會跟著不見
  }

  // 網址和圖示／浮層開啟時不同（站內換頁）：先收掉舊的
  function navCheck() {
    if (phase !== 'idle' && openHref && location.href !== openHref) closeAll('nav');
  }

  function skip(why) {
    if (phase === 'icon') closeAll('skip');
    diag('sel-skip', { reason: why });
  }

  // ---- 選取文字之後：判斷要不要出圖示（或 direct 直接送）----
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
    if (isWriteHost(doc.activeElement)) { skip('own'); return; }   // 焦點在寫作面板裡（在面板的欄位裡選字；第六階段修訂 9）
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
    const langHint = langOf(r.commonAncestorContainer) || attrOfEl(doc.documentElement, 'lang') || '';
    const why = selectionSkipReason(text, { targetLang: cacheView.targetLang, translateSameLang: cacheView.translateSameLang, langHint });
    if (why) { skip(why); return; }
    const key = `${location.href}\u0000${text}`;
    if (phase === 'icon' && key === lastKey) { repositionIcon(); return; }   // 同一個選取：不重畫，只重新定位（被藏起來的再出現）
    // 起點現在就抄下來：送出在讀完設定之後，那時選取範圍可能已經變了或沒了
    pending = { text, anchor: r.commonAncestorContainer, start: { node: r.startContainer, offset: r.startOffset }, langHint, rect: rectOf(r), href: location.href, partial: cur.partial || null };
    lastKey = key;
    if (cacheView.trigger === 'direct') {
      if (key === lastDirectKey) return;
      lastDirectKey = key;
      activate('direct');
      return;
    }
    showIcon();
  }

  // 快照說停用：這頁第一次選取時重讀一次設定（只讀設定），剛重新啟用的不用重開瀏覽器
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

  // ---- 觸發：讀設定（每次）→ 用新設定重判 → 送出 ----
  function activate(source) {
    if (!pending || !ensureHost()) return;
    homeFor(pending.anchor);
    clearHover();
    stopStream(true);
    abortInflight();
    const my = ++seq;
    const p = pending;
    // 這次請求的起點（另抄一份，不跟著 pending 之後的更新）：結果回來重擺浮層時用來確認選取還是同一處
    reqStart = p.start ? { node: p.start.node, offset: p.start.offset } : null;
    phase = 'panel';
    watchScroll();   // 浮層不跟著捲動：不再聽
    openHref = location.href;
    renderLoading();
    diag('sel-trigger', { source, chars: p.text.length });
    callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：使用者有動作了，順便查新版（外層自己節流）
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
      // 回應裡的 settings 含通行碼：只抽需要的欄位（白名單），原始回應不留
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
        // 觸發方式改成要點圖示了：不送，改出圖示
        panelEl.classList.remove('show');
        showIcon();
        return;
      }
      if (why) { closeAll('setting'); return; }
      send(my, p, v, source);
    });
  }

  function send(my, p, v, source) {
    // 選取處已經看不到（讀設定期間被收合或藏起來）：作廢、不送
    if (containerHidden(p.anchor) || (p.start && containerHidden(p.start.node))
      || visHidden(elementOf((p.start && p.start.node) || p.anchor))) {
      diag('sel-skip', { reason: 'hidden' });
      closeAll('hidden');
      return;
    }
    const para = paraTextOf(p.anchor, p.start, p.partial);
    const context = buildSelectionContext(para.text, p.text, SELECTION_CONTEXT_MAX_CHARS, para.offset);
    const body = noProto();
    body.text = p.text;
    if (context) body.context = context;
    body.targetLang = v.targetLang;
    const href = location.href;
    const t0 = performance.now();
    const ctxChars = context ? context.length : 0;
    diag('sel-send', { chars: p.text.length, ctx: ctxChars, timeoutMs: v.timeoutMs, source });
    if (legacyOnly) sendLegacy(my, body, v, t0, href);
    else startStream(my, body, v, t0, href);
  }

  // 回應回來時網址已經換了（站內換頁、沒有事件）：丟棄並收掉（closeAll 會停取件、送取消）
  function droppedByNav(href, t0) {
    if (location.href === href) return false;
    diag('sel-result', { ok: false, dropped: 'nav', ms: Math.round(performance.now() - t0) });
    closeAll('nav');
    return true;
  }

  // 結果（selectionOutcome 的形狀）→ 浮層；sel-result 的欄位與 0.9.4 相同
  function showOutcome(out, ms, v) {
    if (out.ok) {
      diag('sel-result', out.fallback ? { ok: true, status: 200, ms, kind: out.result.kind, cached: out.cached, fallback: out.fallback }
        : { ok: true, status: 200, ms, kind: out.result.kind, cached: out.cached });
      renderResult(out.result, v.targetLang, fallbackNoteKey(out.fallback));
      return;
    }
    if (out.key === null) return;
    diag('sel-result', { ok: false, status: out.status, code: out.code || null, ms, issue: out.key });
    renderError(out.key);
  }

  // 舊端點 POST /translate/selection：一次回整份（伺服器還沒更新時用；行為與 0.9.4 相同）
  function sendLegacy(my, body, v, t0, href) {
    inflight = selRequest('POST', SELECTION_PATH, body, v.timeoutMs, (r) => {
      if (my !== seq) return;
      inflight = null;
      if (droppedByNav(href, t0)) return;
      showOutcome(selectionOutcome(r), Math.round(performance.now() - t0), v);
    });
  }

  // 交件：200 → 顯示；202 → 取件；404／405 → 這頁改用舊端點重送
  function startStream(my, body, v, t0, href) {
    const s = { my, id: null, v, t0, href, timer: null, deadline: null, polls: 0, revs: 0, rev: null, text: null, first: null, fails: 0, partText: null };
    stream = s;
    inflight = selRequest('POST', SELECTION_START_PATH, body, v.timeoutMs, (r) => {
      const st = selectionStreamStep(r, 'start');
      if (stream !== s || my !== seq) {
        if (st.step === 'id') sendCancel(st.id);   // 拿到編號時已經不是目前的：退掉（審查後修訂 E）
        return;
      }
      inflight = null;
      if (st.step === 'legacy') {
        legacyOnly = true;   // 伺服器是舊的：換頁丟棄時也照記
        diag('sel-legacy', { status: Number(r.status) || 0 });
      }
      if (st.step === 'id') s.id = st.id;
      if (droppedByNav(href, t0)) return;   // 先看網址（換頁就丟棄，有編號會送取消），再決定退回舊端點
      if (st.step === 'legacy') {
        stream = null;
        sendLegacy(my, body, v, t0, href);
        return;
      }
      if (st.step !== 'id') { endStream(s, st.outcome, false); return; }
      // 整體時限沿用反白翻譯的時限（從送出交件算起）：到了照現有的逾時錯誤顯示，並送一次取消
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

  // 取件：一筆回來才送下一筆；沒變或失敗一次等 150 毫秒；連續 2 筆失敗才算失敗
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
      // 先看 rev（變了＝之前的半截作廢），text 每次都是目前全部的半截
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

  // 結束：停取件（伺服器可能還在 → 送取消）、記數字、顯示
  function endStream(s, out, cancel) {
    stopStream(cancel);
    abortInflight();
    const ms = Math.round(performance.now() - s.t0);
    if (out.key !== null || out.ok) diag('sel-stream', { first: s.first, polls: s.polls, done: ms, revs: s.revs });
    showOutcome(out, ms, s.v);
  }

  // ---- 複製譯文：先試 navigator.clipboard，失敗退回 shadow root 裡的隱藏 textarea＋execCommand('copy') ----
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
    try { ta.remove(); } catch (_) { /* 忽略 */ }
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

  // ---- 事件（操作事件只認使用者親手的：isTrusted）----
  function onIconClick(e) {
    if (!e || e.isTrusted !== true || phase !== 'icon') return;
    activate('click');
  }

  // 鍵盤：Enter／空白鍵＝點擊（自動重複不算）；焦點移到浮層，下一個 Tab 就是複製鈕
  function onIconKey(e) {
    if (!e || e.isTrusted !== true || phase !== 'icon') return;
    const k = String(e.key || '');
    if (k !== 'Enter' && k !== ' ' && k !== 'Spacebar') return;
    if (typeof e.preventDefault === 'function') e.preventDefault();   // 空白鍵不捲頁、Enter 不送出頁面表單
    if (e.repeat === true) return;
    activate('click');
    if (phase === 'panel' && panelEl) {
      try { panelEl.focus({ preventScroll: true }); } catch (_) { /* 忽略 */ }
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

  // 用鍵盤選取（Shift＋方向鍵、Ctrl／⌘＋A）
  function onKeyUp(e) {
    if (!e || e.isTrusted !== true || fromSelf(e)) return;
    const k = String(e.key || '');
    if (!(e.shiftKey === true || k === 'Shift' || ((e.ctrlKey === true || e.metaKey === true) && k.toLowerCase() === 'a'))) return;
    navCheck();
    evaluate('key');
  }

  // 鍵盤焦點在自己身上（Tab 到圖示）：closed shadow root 對外把 activeElement 重定向成宿主。
  // 宿主在網站的 shadow tree 裡（對話框類容器）時，document 的 activeElement 是外層的 shadow host：改看宿主所在根的
  function focusOnSelf() {
    if (!host) return false;
    let r = doc;
    try { if (typeof host.getRootNode === 'function') r = host.getRootNode() || doc; } catch (_) { r = doc; }
    return r.activeElement === host;
  }

  // 選取真的沒了（不是按在或焦點移到自己身上造成的）→ 只有圖示時收掉
  function onSelectionChange(e) {
    if (!e || e.isTrusted !== true) return;
    if (lastDirectKey && !currentSelection()) lastDirectKey = '';
    if (phase !== 'icon' || pressingSelf || focusOnSelf()) return;
    if (!currentSelection()) { closeAll('collapsed'); return; }
    repositionIcon();   // 選取還在但可能換了位置或文字（尋找下一個、Shift＋方向鍵）：跟著定位、更新起點；文字不同先藏
  }

  // 焦點離開圖示：那時選取已經沒了 → 收掉（聚焦期間選取消失時沒收）
  function onIconBlur() {
    if (phase !== 'icon' || pressingSelf || focusOnSelf()) return;
    if (!currentSelection()) closeAll('collapsed');
  }

  function onPointerDown(e) {
    if (!e || e.isTrusted !== true) return;
    if (fromSelf(e)) { pressingSelf = true; return; }
    pressingSelf = false;
    if (phase !== 'idle') closeAll('outside');
  }

  // 放開：不論在哪裡放開都結束「按在自己身上」（pointerdown 被擋時瀏覽器可能不再送相容的 mouseup）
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
  }

  return {
    isDead: () => dead,
    phase: () => phase,
    setSitePlayerOpen: g(setSitePlayerOpen, 'sel-site-player'),
  };
}

// ===========================================================================
// 輸入框翻譯（輸入框打好字 → 快捷鍵 → 換成譯文；plans/imt-lite-m5-input.md 第 2 批、Claude 修訂與審查後修訂）
// ===========================================================================
// 按鍵當下先看快照（修訂 9），觸發後每次讀設定重判；只收真按鍵、組字中不算（修訂 2）。回來時一切沒變才寫回（不搶焦點）。
// 寫回（修訂 11）：insertText 優先（保留原生 Ctrl+Z），備援用原生 setter 並給 10 秒「復原」（修訂 4）。

const INPUT_HOST_ID = 'yakuru-input';
const INP_TIP_MS = 2000;                   // 一般提示（已翻譯、已取消、同語言、已復原）
const INP_ERROR_MS = 4000;                 // 錯誤提示
const INP_UNDO_MS = 10000;                 // 備援寫回後可復原的時限
const INP_HOST_READD_MAX = 3;              // 宿主被網頁移除時最多補回幾次
// 其餘提示鍵用錯誤樣式（wrt*：寫作面板插入後借用這裡的提示與復原）
const INP_OK_KEYS = new Set(['inpLoading', 'inpDone', 'inpDoneUndo', 'inpUndone', 'inpSameLang', 'wrtInserted', 'wrtInsertedUndo']);

const INP_CSS = [
  '.tip{position:fixed;box-sizing:border-box;display:none;align-items:center;gap:8px;max-width:360px;padding:6px 10px;border-radius:6px;'
    + 'background:rgba(32,32,32,.92);color:#fff;font:400 13px/1.4 "Segoe UI",system-ui,sans-serif;letter-spacing:normal;text-align:left;'
    + 'white-space:normal;overflow-wrap:anywhere;box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:auto;}',
  '.tip.show{display:flex;}',
  '.msg{white-space:pre-line;}',   // 暫時改用別的引擎時的第二行
  '.tip.err{background:rgba(150,30,30,.94);}',
  '.undo{all:unset;display:none;cursor:pointer;font-size:12px;line-height:1.4;padding:1px 8px;border-radius:4px;border:1px solid rgba(255,255,255,.5);color:inherit;}',
  '.undo.show{display:inline-block;}',
  '.undo:hover{background:rgba(255,255,255,.12);}',
  '.undo:focus-visible{outline:2px solid #8ab4f8;outline-offset:1px;}',
].join('\n');

function startInput(diag, loaderHost) {
  // ---- document-start 先留住會用到的內建函式（網頁的程式之後才執行，改不到這些參照）----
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

  // ---- 狀態 ----
  let cacheView = inputCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 提示語言用；按鍵當下會重讀
  let dead = false;
  let sitePlayerOpen = false;
  let composing = false;             // compositionstart～compositionend
  const seenPasswords = new WeakSet();   // 曾經是密碼框的欄位（「顯示密碼」把 type 改成 text 之後仍不碰）
  let seq = 0;
  let job = null;                    // 進行中的一次翻譯（同時只有一個）
  let undoRec = null;                // 備援寫回後的復原紀錄 { el, before, after, until }
  let tipTimer = null;
  const listeners = [];
  // 宿主（第一次要顯示提示時才建）
  let host = null;
  let tipEl = null;
  let msgEl = null;
  let undoBtn = null;
  let hostReadds = 0;

  function uiLang() { return pickUiLang(cacheView.uiLang || readStored('uiLang', ''), navigatorLang()); }

  // 例外一律收在這裡：記一行、拿掉自己的東西、停到重新整理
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
      try { target.removeEventListener(type, fn, opts); } catch (_) { /* 忽略 */ }
    }
    try { if (host) host.remove(); } catch (_) { /* 忽略 */ }
    host = null;
  }

  function listen(target, type, fn, opts) {
    const h = g(fn, `inp-${type}`);
    target.addEventListener(type, h, opts);
    listeners.push([target, type, h, opts]);
  }

  // ---- 請求（同反白翻譯）----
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

  // ---- 欄位 ----
  // 按鍵的真正目標取 composedPath()[0]（open shadow root 會換成宿主；修訂 1）；closed 的拿不到，不合格
  function targetOf(e) {
    try {
      if (typeof e.composedPath === 'function') {
        const p = e.composedPath();
        if (p && p.length && p[0]) return p[0];
      }
    } catch (_) { /* 退回 target */ }
    return e.target || null;
  }

  // 目前的焦點：沿著 open shadow root 一路往裡取 activeElement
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
    try { if (el.form && el.form.nodeType === 1) return el.form; } catch (_) { /* 退回往上找 */ }
    for (let n = el.parentNode, depth = 0; n && n.nodeType === 1 && depth < 64; n = n.parentNode, depth++) {
      if (tagOf(n) === 'FORM') return n;
    }
    return null;
  }

  // 同一個 <form> 裡有 type=password、而且 name 或 id 和這個欄位相同（「顯示密碼」換成同名的 text 欄位）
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

  // ---- 提示宿主：一個 closed shadow root（只是樣式封裝，網頁仍能移除宿主）----
  function ensureHost() {
    if (host) {
      if (host.isConnected === false && doc.documentElement) {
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
    // 按下「復原」不讓輸入框失去焦點：pointerdown／mousedown 一律 preventDefault
    undo.addEventListener('pointerdown', g(keepFocus, 'inp-keep'));
    undo.addEventListener('mousedown', g(keepFocus, 'inp-keep'));
    undo.addEventListener('click', g(onUndoClick, 'inp-undo-click'));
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
  }

  // 輸入框旁的提示（下方放不下放上方）；withUndo＝帶「復原」鈕；note＝第二行的提示鍵（暫時改用別的引擎，選填）
  function showTip(el, key, ms, withUndo, note) {
    if (!ensureHost()) return;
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
        if (withUndo) undoRec = null;
      }, 'inp-tip'), ms);
    }
  }

  // ---- 寫入：原生 value setter（網站包過的不經手）＋一次 composed 的 input 事件（修訂 11；全檔唯一的 dispatchEvent）----
  function nativeWrite(el, v) {
    const setter = tagOf(el) === 'TEXTAREA' ? setAreaValue : setInputValue;
    if (setter) setter.call(el, v);
    else el.value = v;
    if (EventCtor) el.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
  }

  // ---- 一次翻譯的流程 ----
  function endJob(j) {
    if (job === j) job = null;
    try { j.el.removeEventListener('input', j.onEdit, true); } catch (_) { /* 忽略 */ }
    const h = j.inflight;
    j.inflight = null;
    try { if (h && typeof h.abort === 'function') h.abort(); } catch (_) { /* 忽略 */ }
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

  // 網站把欄位換掉時找接手的替身：原欄位還在就回原欄位；離開文件才掃文件本身，
  // 合格、值與標籤相同、name／placeholder／aria-label 對得上的恰好一個才接手（空欄位不接手）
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

  // 翻譯中的工作換到替身欄位：編輯次數的監聽一起搬過去
  function rebindJobEl(j, next) {
    try { j.el.removeEventListener('input', j.onEdit, true); } catch (_) { /* 忽略 */ }
    next.addEventListener('input', j.onEdit, true);
    j.el = next;
  }

  // 寫回前（修訂 10）：元素、網址、資格、焦點、值、編輯次數都沒變；元素離開文件時先找替身
  function stillValid(j) {
    if (j.el.isConnected === false) {
      const next = resolveField(j.el, j.v1);
      if (next && deepActive() === next) rebindJobEl(j, next);
    }
    return j.el.isConnected !== false && location.href === j.href && eligible(j.el)
      && deepActive() === j.el && String(j.el.value) === j.v1 && j.edits === j.editsBase;
  }

  // 按的是快捷鍵清單裡的一組：先看快照決定攔不攔，再開始流程
  function onTrigger(e, el) {
    if (!el || !eligible(el)) return;
    if (sitePlayerOpen) { diag('inp-skip', { reason: 'player' }); return; }
    if (doc.fullscreenElement) { diag('inp-skip', { reason: 'fullscreen' }); return; }
    const v0 = String(el.value);
    const first = parseInputText(v0, DEFAULT_INPUT.targetLang);
    if (!first.ok && first.reason === 'empty') return;   // 沒有要翻的字（空的、只有 //）：當成一般按鍵
    cacheView = inputCacheView(readStored(SETTINGS_CACHE_KEY, ''));   // 其他分頁可能剛改寫過：按鍵當下才讀
    const v = cacheView;
    if (!matchInputShortcut(e, v.shortcut)) return;   // 不是設定的那一組（快照不知道時是預設的 Alt+I）
    if (v.known) {
      const why = inputSiteReason(location.hostname, v);
      if (why) { diag('inp-skip', { reason: why }); return; }
    }
    // 同一個輸入框正在翻：不重送（快捷鍵照樣攔，免得打出字母把翻譯中的文字改掉）
    if (job && job.el === el) {
      if (v.known && typeof e.preventDefault === 'function') e.preventDefault();
      diag('inp-skip', { reason: 'busy' });
      return;
    }
    if (v.known && typeof e.preventDefault === 'function') e.preventDefault();
    begin(el, v0, v.shortcut, v.known);
  }

  function begin(el, v0, pressed, known) {
    if (job) {   // 另一個輸入框的翻譯：焦點已經移走，回來也會被丟棄；它的「翻譯中」提示一起收掉
      abortJob('replaced');
      hideTip();
    }
    if (undoRec) clearUndo();
    const j = { my: ++seq, el, v0, v1: null, edits: 0, editsBase: 0, pressed, known, href: location.href, inflight: null, onEdit: null };
    j.onEdit = () => { j.edits++; };   // 不看 isTrusted：網站或瀏覽器改了值都算
    el.addEventListener('input', j.onEdit, true);
    job = j;
    diag('inp-trigger', { chars: v0.length, known });
    callHost(loaderHost, 'notifyPlayerOpen');   // 載入器：使用者有動作了，順便查新版（外層自己節流）
    setTimeout(g(() => afterTick(j), 'inp-tick'), 0);
  }

  // 延一拍：觸發的按鍵沒被攔下時（快照不知道）打出來的字已經進了輸入框 → 取消（修訂 10）
  function afterTick(j) {
    if (job !== j) return;
    const now = String(j.el.value);
    if (now !== j.v0) { cancel(j, 'typed'); return; }
    j.v1 = now;
    j.editsBase = j.edits;   // 這一拍之後的編輯才算
    if (!stillValid(j)) { cancel(j, 'changed'); return; }
    const p = parseInputText(j.v1, DEFAULT_INPUT.targetLang);
    if (!p.ok) {
      endJob(j);
      diag('inp-skip', { reason: p.reason });
      if (p.reason === 'too-long') showTip(j.el, 'inpTooLong', INP_ERROR_MS);
      return;
    }
    // 沒配對：快照知道有這個功能時才提示（從沒用過的網頁不跳提示）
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
      // 回應裡的 settings 含通行碼：只抽需要的欄位（白名單），原始回應不留
      const settings = r.json.settings;
      const v = inputSettingsView(settings);
      cacheView = v;
      writeStored(SETTINGS_CACHE_KEY, toJson(settingsCacheFrom(settings)));
      const uiNow = uiLangToStore(settings, readStored('uiLang', ''));
      if (uiNow) writeStored('uiLang', uiNow);
      const why = !v.known ? 'no-input'
        : (inputSiteReason(location.hostname, v) || (v.shortcut !== j.pressed ? 'trigger-off' : ''));
      diag('inp-settings', { ok: true, status: r.status, pass: !why, reason: why || null });
      if (why) { endJob(j); return; }   // 舊伺服器、剛關掉、換了快捷鍵：靜靜結束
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
      const note = fallbackNoteKey(out.fallback);
      if (out.result.sameLang) {
        endJob(j);
        showTip(j.el, 'inpSameLang', INP_TIP_MS, false, note);
        return;
      }
      write(j, p, out.result.translation, note);
    });
  }

  // 寫回（修訂 11）：insertText 回 true 或已改到欄位 → 到此為止（網站改寫也不補）；完全沒動到才用原生 setter
  // note：暫時改用別的引擎時，成功提示多一行（fallbackNoteKey）
  function write(j, p, translation, note) {
    const el = j.el;
    const expected = j.v1.slice(0, p.replaceStart) + translation;
    const before = stripInputTrail(j.v1);
    // 欄位有長度上限、寫進去會被截掉：兩條路徑都不寫（原文一字不動），不悄悄弄丟譯文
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
      // 網站自己改寫了結果：不補寫（修訂 11），但要講，不顯示一般的成功訊息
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

  // ---- 寫作面板的插入（第六階段修訂 6、16）：整個欄位換成 str；insertText 優先，備援帶 10 秒「復原」。
  // 再確認焦點、資格、值等於 expected 才寫；比 maxLength；絕不送出表單、不模擬 Enter。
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
    if (job) {   // 正在等的輸入框翻譯：作廢（回來時值已經變了，本來也會丟棄）
      abortJob('replaced');
      hideTip();
    }
    if (undoRec) clearUndo();
    let edits = 0;
    const onEdit = () => { edits++; };   // 不看 isTrusted：網站或瀏覽器改了值都算
    el.addEventListener('input', onEdit, true);
    let ok = false;
    try {
      el.setSelectionRange(0, String(el.value).length);
      ok = !!execCmd && deepActive() === el && execCmd.call(doc, 'insertText', false, s) === true;
    } catch (_) {
      ok = false;
    }
    try { el.removeEventListener('input', onEdit, true); } catch (_) { /* 忽略 */ }
    if (ok || edits > 0) {
      const exact = String(el.value) === s;
      diag('inp-write', { via: 'insertText', ok, exact, from: 'write' });
      if (exact) showTip(el, 'wrtInserted', INP_TIP_MS);
      else showTip(el, 'wrtInsertRewritten', INP_ERROR_MS);
      return { ok: true, via: 'insertText' };
    }
    if (String(el.value) !== expected) {   // 沒有 input 事件、值卻被悄悄改了：不補寫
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

  // Ctrl+Z／Cmd+Z（不含 Shift、Alt）在那個輸入框上 → 攔下來復原；條件不成立就放行（交給瀏覽器原本的復原）
  function onUndoKey(e) {
    if (!(e.code === 'KeyZ' && (e.ctrlKey === true || e.metaKey === true) && e.shiftKey !== true && e.altKey !== true)) return false;
    if (!undoUsable()) { clearUndo(); return false; }
    if (targetOf(e) !== undoRec.el) return false;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    doUndo('key');
    return true;
  }

  // ---- 按鍵 ----
  function onKeyDown(e) {
    if (!e || e.isTrusted !== true) return;
    // 在寫作面板裡按的鍵（closed shadow root 對外只看得到宿主）：一律不管（快捷鍵、Ctrl+Z 都不動）
    if (isWriteHost(targetOf(e)) || isWriteHost(doc.activeElement)) return;
    if (undoRec && onUndoKey(e)) return;
    // 組字中（輸入法選字）：快捷鍵不算（修訂 2；不看 keyCode 229——輸入法開著但沒在組字時也可能是 229）
    if (e.isComposing === true || composing) return;
    const el = targetOf(e);
    if (e.repeat === true) return;
    for (const s of INPUT_SHORTCUTS) {
      if (matchInputShortcut(e, s)) { onTrigger(e, el); return; }
    }
  }

  // 組字中不認快捷鍵（同寫作面板）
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

  // 頁面原本就有的密碼框：DOM 載好時掃一次記下來（之後聚焦／按鍵時看到 type=password 也會記）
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
    // 給寫作面板的欄位小工具（第六階段修訂 6）：資格與寫入／復原只有這一套；模組停用後回 undefined
    field: {
      eligible: g(eligible, 'inp-field-eligible'),
      deepActive: g(deepActive, 'inp-field-active'),
      replaceValue: g(replaceValue, 'inp-field-replace'),
      resolveField: g(resolveField, 'inp-field-resolve'),
    },
  };
}

// ===========================================================================
// [shell-begin]
// 分流：Node（測試）只匯出純邏輯；被載入器當覆蓋版執行 → 直接啟動；其餘（Tampermonkey 裝的那一份）→ 外層啟動器
// ===========================================================================

if (typeof module === 'object' && module.exports) {
  module.exports = pure;
} else if (typeof __IMT_LOADER__ !== 'undefined' && __IMT_LOADER__ !== null && __IMT_LOADER__.isOverride === true) {
  startBrowser(__IMT_LOADER__);   // 不包 try：例外要讓外層看到（外層會隔離這一版）
} else {
  try { bootLoader(); } catch (_) { /* 腳本自己出錯不影響頁面 */ }
}
// [shell-end]
