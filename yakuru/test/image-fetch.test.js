'use strict';
// 圖片下載器（SSRF 防護）與檔頭解析的單元測試。
// 不連外網：DNS 用注入的 lookup；連線用注入的 requestImpl——記下下載器要連的位址與標頭，
// 再改連到本測試自己開的 127.0.0.1 伺服器（這只是測試的轉接，下載器本身沒有任何回送位址的例外）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const {
  isBlockedIp, parseImageHeader, fetchImage, normalizeOrigin, ImageError,
  DEFAULT_MAX_BYTES, DEFAULT_TIMEOUT_MS, MAX_REDIRECTS, MAX_SIDE, MAX_PIXELS,
} = require('../image-fetch');

const SAMPLE = fs.readFileSync(path.join(__dirname, 'fixtures', 'image-sample.png'));
const PUBLIC_V4 = '93.184.216.34';

// ---------------------------------------------------------------------------
// 測試用最小檔頭
// ---------------------------------------------------------------------------

function pngHeader(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b[24] = 8; b[25] = 6;
  return b;
}

function gifHeader(ver, w, h) {
  const b = Buffer.alloc(13);
  b.write(ver, 0, 'latin1');
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  return b;
}

// JPEG：SOI、（可選）APP 區段、SOF（marker）、之後隨便幾個位元組
function jpegHeader(w, h, { sof = 0xc0, app = 16, fill = 0, sosFirst = false } = {}) {
  const parts = [Buffer.from([0xff, 0xd8])];
  if (app) {
    const seg = Buffer.alloc(2 + 2 + app - 2);
    seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(app, 2);
    parts.push(seg);
  }
  if (sosFirst) parts.push(Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]));
  parts.push(Buffer.alloc(fill, 0xff));
  const sofSeg = Buffer.alloc(2 + 17);
  sofSeg[0] = 0xff; sofSeg[1] = sof; sofSeg.writeUInt16BE(17, 2);
  sofSeg[4] = 8; sofSeg.writeUInt16BE(h, 5); sofSeg.writeUInt16BE(w, 7); sofSeg[9] = 3;
  parts.push(sofSeg, Buffer.from([0xff, 0xda]));
  return Buffer.concat(parts);
}

function riff(fourcc, payload) {
  const chunk = Buffer.alloc(8 + payload.length);
  chunk.write(fourcc, 0, 'latin1');
  chunk.writeUInt32LE(payload.length, 4);
  payload.copy(chunk, 8);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(4 + chunk.length, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, chunk]);
}

function webpVp8(w, h) {
  const p = Buffer.alloc(10);
  p[0] = 0x10; p[1] = 0x02; p[2] = 0x00;           // frame tag（關鍵影格）
  p[3] = 0x9d; p[4] = 0x01; p[5] = 0x2a;           // 起始碼
  p.writeUInt16LE(w & 0x3fff, 6);
  p.writeUInt16LE(h & 0x3fff, 8);
  return riff('VP8 ', p);
}

function webpVp8l(w, h) {
  const p = Buffer.alloc(5);
  p[0] = 0x2f;
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  p.writeUInt32LE(bits >>> 0, 1);
  return riff('VP8L', p);
}

function webpVp8x(w, h) {
  const p = Buffer.alloc(10);
  p.writeUIntLE(w - 1, 4, 3);
  p.writeUIntLE(h - 1, 7, 3);
  return riff('VP8X', p);
}

// ---------------------------------------------------------------------------
// isBlockedIp
// ---------------------------------------------------------------------------

test('isBlockedIp：IPv4 的回送／私網／CGNAT／連結本機／保留／文件／基準測試／群播／240/4（含廣播）全擋', () => {
  for (const ip of [
    '127.0.0.1', '127.255.255.254', '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255',
    '172.16.0.1', '172.31.255.255', '192.168.0.1', '192.168.255.255', '100.64.0.1', '100.127.255.255',
    '169.254.169.254', '169.254.0.1', '192.0.0.1', '192.0.0.170', '192.0.2.5', '198.18.0.1', '198.19.255.255',
    '198.51.100.7', '203.0.113.9', '192.88.99.1', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255',
  ]) assert.equal(isBlockedIp(ip), true, ip);
});

test('isBlockedIp：公開的 IPv4 放行（含各封鎖網段的邊界外一格）', () => {
  for (const ip of [
    '8.8.8.8', '1.1.1.1', PUBLIC_V4, '11.0.0.1', '9.255.255.255', '172.15.255.255', '172.32.0.0',
    '100.63.255.255', '100.128.0.0', '169.253.255.255', '169.255.0.0', '192.167.255.255', '192.169.0.0',
    '192.0.1.1', '192.0.3.0', '198.17.255.255', '198.20.0.0', '198.51.99.255', '203.0.112.255', '223.255.255.255',
  ]) assert.equal(isBlockedIp(ip), false, ip);
});

test('isBlockedIp：IPv6 的 ::、::1、ULA、連結本機、群播、NAT64、6to4、Teredo、文件、丟棄、內嵌 IPv4 的各種寫法全擋', () => {
  for (const ip of [
    '::', '::1', '0:0:0:0:0:0:0:1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf:ffff::1', 'fe80::1%eth0', 'ff02::1', 'ff0e::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::ffff:a9fe:a9fe', '::ffff:10.0.0.1', '::ffff:192.168.1.1',
    '::127.0.0.1', '::7f00:1', '::ffff:0:7f00:1', '::ffff:0:808:808',
    '64:ff9b::7f00:1', '64:ff9b::808:808', '64:ff9b:1::1', '2002:7f00:1::1', '2002:808:808::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001::1', '2001:db8::1', '2001:db8:ffff::1', '100::1', '3fff::1', 'fec0::1',
  ]) assert.equal(isBlockedIp(ip), true, ip);
});

test('isBlockedIp：公開的 IPv6（2000::/3 裡的一般位址）與內嵌公開 IPv4 的 ::ffff: 放行', () => {
  for (const ip of ['2606:4700:4700::1111', '2001:4860:4860::8888', '2400:cb00::1', '2a00:1450:4001::1', '2001:200::1', '::ffff:8.8.8.8', '::ffff:808:808']) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test('isBlockedIp：不是 IP 的字串一律當成封鎖（寧可擋）', () => {
  for (const v of ['', 'localhost', 'example.com', '1.2.3', '1.2.3.4.5', '256.0.0.1', '::g', null, undefined, 5, {}]) {
    assert.equal(isBlockedIp(v), true, String(v));
  }
});

// ---------------------------------------------------------------------------
// parseImageHeader
// ---------------------------------------------------------------------------

test('parseImageHeader：自製測試圖（PNG 1200×800）', () => {
  assert.deepEqual(parseImageHeader(SAMPLE), { mediaType: 'image/png', width: 1200, height: 800 });
  assert.deepEqual(parseImageHeader(pngHeader(1, 1)), { mediaType: 'image/png', width: 1, height: 1 });
});

test('parseImageHeader：JPEG（SOF0、SOF2、前面有 APP 區段與填充 0xFF）、GIF87a／89a、WebP（VP8／VP8L／VP8X）寬高正確', () => {
  assert.deepEqual(parseImageHeader(jpegHeader(640, 480)), { mediaType: 'image/jpeg', width: 640, height: 480 });
  assert.deepEqual(parseImageHeader(jpegHeader(1024, 768, { sof: 0xc2, app: 300, fill: 3 })), { mediaType: 'image/jpeg', width: 1024, height: 768 });
  assert.deepEqual(parseImageHeader(jpegHeader(33, 44, { sof: 0xc1, app: 0 })), { mediaType: 'image/jpeg', width: 33, height: 44 });
  assert.deepEqual(parseImageHeader(gifHeader('GIF87a', 300, 200)), { mediaType: 'image/gif', width: 300, height: 200 });
  assert.deepEqual(parseImageHeader(gifHeader('GIF89a', 1, 65535 > 4096 ? 400 : 1)), { mediaType: 'image/gif', width: 1, height: 400 });
  assert.deepEqual(parseImageHeader(webpVp8(800, 600)), { mediaType: 'image/webp', width: 800, height: 600 });
  assert.deepEqual(parseImageHeader(webpVp8l(1201, 799)), { mediaType: 'image/webp', width: 1201, height: 799 });
  assert.deepEqual(parseImageHeader(webpVp8x(4000, 3000)), { mediaType: 'image/webp', width: 4000, height: 3000 });
});

test('parseImageHeader：SVG／HTML／空的／截斷的／JPEG 先遇到 SOS／區段長度超出檔尾 → IMAGE_UNSUPPORTED（415）', () => {
  const unsupported = (e) => e instanceof ImageError && e.code === 'IMAGE_UNSUPPORTED' && e.status === 415;
  for (const [label, buf] of [
    ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>')],
    ['html', Buffer.from('<!DOCTYPE html><html><body>not an image</body></html>')],
    ['empty', Buffer.alloc(0)],
    ['png 截斷', pngHeader(10, 10).subarray(0, 20)],
    ['png 寬 0', pngHeader(0, 10)],
    ['png 少了 IHDR', Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(16)])],
    ['gif 截斷', gifHeader('GIF89a', 1, 1).subarray(0, 8)],
    ['gif 高 0', gifHeader('GIF89a', 5, 0)],
    ['jpeg 截斷', jpegHeader(10, 10).subarray(0, 12)],
    ['jpeg 先遇到 SOS', jpegHeader(10, 10, { sosFirst: true })],
    ['jpeg 區段長度超出檔尾', Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0, 0])],
    ['jpeg 區段長度小於 2', Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0xff, 0xc0])],
    ['jpeg 只有 SOI', Buffer.from([0xff, 0xd8])],
    ['webp 不認得的區塊', riff('ABCD', Buffer.alloc(10))],
    ['webp VP8 起始碼錯', (() => { const b = webpVp8(10, 10); b[23] = 0; return b; })()],
    ['webp VP8L 簽章錯', (() => { const b = webpVp8l(10, 10); b[20] = 0; return b; })()],
    ['webp 截斷', webpVp8x(10, 10).subarray(0, 25)],
    ['bmp', Buffer.from('424d000000000000000036000000280000000a0000000a000000', 'hex')],
    ['非 buffer', 'GIF89a'],
  ]) assert.throws(() => parseImageHeader(buf), unsupported, label);
});

test('parseImageHeader：單邊超過 4096 或總像素超過 16,000,000 → IMAGE_TOO_LARGE（413）；剛好在上限內放行', () => {
  assert.equal(MAX_SIDE, 4096);
  assert.equal(MAX_PIXELS, 16000000);
  const tooLarge = (e) => e instanceof ImageError && e.code === 'IMAGE_TOO_LARGE' && e.status === 413;
  assert.throws(() => parseImageHeader(pngHeader(4097, 10)), tooLarge);
  assert.throws(() => parseImageHeader(pngHeader(10, 4097)), tooLarge);
  assert.throws(() => parseImageHeader(pngHeader(4096, 4096)), tooLarge, '16,777,216 像素');
  assert.throws(() => parseImageHeader(webpVp8x(5000, 100)), tooLarge);
  assert.throws(() => parseImageHeader(jpegHeader(4100, 100)), tooLarge);
  assert.deepEqual(parseImageHeader(pngHeader(4000, 4000)), { mediaType: 'image/png', width: 4000, height: 4000 }, '剛好 16,000,000');
  assert.deepEqual(parseImageHeader(pngHeader(4096, 3906)), { mediaType: 'image/png', width: 4096, height: 3906 });
});

// ---------------------------------------------------------------------------
// normalizeOrigin
// ---------------------------------------------------------------------------

test('normalizeOrigin：只取 http／https 的來源（去掉路徑與查詢字串）；其他一律 null', () => {
  assert.equal(normalizeOrigin('https://page.example'), 'https://page.example');
  assert.equal(normalizeOrigin('https://Page.Example:443/a/b?q=secret#x'), 'https://page.example');
  assert.equal(normalizeOrigin('http://page.example:8080/'), 'http://page.example:8080');
  for (const v of ['', 'null', 'ftp://x', 'file:///C:/x', 'javascript:alert(1)', 'not a url', 'https://u:p@page.example', null, 5, undefined, 'x'.repeat(300)]) {
    assert.equal(normalizeOrigin(v), null, String(v));
  }
});

// ---------------------------------------------------------------------------
// fetchImage：測試用的上游伺服器與注入點
// ---------------------------------------------------------------------------

let upstream;
let upstreamPort;
const routes = new Map(); // path → (req, res) => void
const seen = [];          // 上游收到的請求 { path, headers }

test.before(async () => {
  upstream = http.createServer((req, res) => {
    seen.push({ path: req.url, headers: req.headers });
    const fn = routes.get(req.url.split('?')[0]);
    if (!fn) { res.writeHead(404); res.end('NOPE'); return; }
    fn(req, res);
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  upstreamPort = upstream.address().port;
});
test.after(async () => {
  upstream.closeAllConnections();
  await new Promise((r) => upstream.close(r));
});

// 回 { requestImpl, calls }：calls 記下載器交給 http.request 的選項（要連的位址、標頭、servername）
function rerouter() {
  const calls = [];
  const requestImpl = (opts) => {
    calls.push(opts);
    const { servername, ...rest } = opts; // eslint-disable-line no-unused-vars
    return http.request({ ...rest, protocol: 'http:', host: '127.0.0.1', family: 4, port: upstreamPort });
  };
  return { requestImpl, calls };
}

// 回 { lookup, asked }：names 是 主機名 → 位址陣列（或丟錯、或永遠不回）
function dnsOf(names) {
  const asked = [];
  const lookup = (host) => {
    asked.push(host);
    const v = names[host];
    if (v === 'hang') return new Promise(() => {});
    if (v instanceof Error) return Promise.reject(v);
    if (!v) return Promise.reject(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
    return Promise.resolve(v.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));
  };
  return { lookup, asked };
}

const sendPng = (buf = SAMPLE, extra = {}) => (req, res) => {
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Set-Cookie': 'sid=QZCOOKIE', ...extra });
  res.end(buf);
};

let seq = 0;
const uniq = (p) => `/${p}-${(seq += 1)}`;

const isCode = (code) => (e) => {
  assert.ok(e instanceof ImageError, `應為 ImageError：${e && e.stack}`);
  assert.equal(e.code, code);
  return true;
};

// ---------------------------------------------------------------------------

test('fetchImage：成功——連到驗過的 IP、保留 Host、https 帶 servername；不帶 cookie；Referer 只有來源；回傳寬高與主機名', async () => {
  const p = uniq('ok');
  routes.set(p, sendPng());
  const { requestImpl, calls } = rerouter();
  const { lookup, asked } = dnsOf({ 'img.example.com': [PUBLIC_V4] });
  const before = seen.length;
  const r = await fetchImage(`https://img.example.com${p}?sig=QZQUERY`, { pageOrigin: 'https://page.example', lookup, requestImpl });
  assert.equal(r.mediaType, 'image/png');
  assert.equal(r.width, 1200);
  assert.equal(r.height, 800);
  assert.equal(r.bytes, SAMPLE.length);
  assert.ok(r.buffer.equals(SAMPLE));
  assert.equal(r.host, 'img.example.com');
  assert.deepEqual(Object.keys(r).sort(), ['buffer', 'bytes', 'height', 'host', 'mediaType', 'width']);
  assert.deepEqual(asked, ['img.example.com']);
  assert.equal(calls.length, 1);
  const o = calls[0];
  assert.equal(o.host, PUBLIC_V4, '連線綁定已驗證的 IP');
  assert.equal(o.family, 4);
  assert.equal(o.protocol, 'https:');
  assert.equal(String(o.port), '443');
  assert.equal(o.servername, 'img.example.com', 'TLS 的 servername 用原主機名');
  assert.equal(o.path, `${p}?sig=QZQUERY`);
  assert.equal(o.method, 'GET');
  assert.equal(o.agent, false, '不共用連線、不帶任何 cookie jar');
  assert.equal(o.headers.Host, 'img.example.com');
  assert.equal(o.headers.Referer, 'https://page.example/');
  const lower = Object.keys(o.headers).map((k) => k.toLowerCase());
  assert.ok(!lower.includes('cookie') && !lower.includes('authorization'));
  const got = seen[before];
  assert.equal(got.headers.referer, 'https://page.example/');
  assert.equal(got.headers.cookie, undefined);
  assert.equal(got.headers.authorization, undefined);
  assert.match(got.headers.accept, /image\/png/);
  assert.equal(got.headers['accept-encoding'], 'identity');
  assert.ok(got.headers['user-agent']);
});

test('fetchImage：Referer 只保留來源（不含路徑與查詢字串）；沒給或不合法的 pageOrigin 不帶；https 網頁對 http 圖片（降級）不帶', async () => {
  const p = uniq('ref');
  routes.set(p, sendPng());
  const { lookup } = dnsOf({ 'img.example.com': [PUBLIC_V4] });
  for (const [pageOrigin, url, expected] of [
    ['https://page.example/article/1?token=QZSECRET', `https://img.example.com${p}`, 'https://page.example/'],
    [undefined, `https://img.example.com${p}`, undefined],
    ['javascript:alert(1)', `https://img.example.com${p}`, undefined],
    ['https://page.example', `http://img.example.com${p}`, undefined],
    ['http://page.example', `http://img.example.com${p}`, 'http://page.example/'],
  ]) {
    const { requestImpl, calls } = rerouter();
    await fetchImage(url, { pageOrigin, lookup, requestImpl });
    assert.equal(calls[0].headers.Referer, expected, `${pageOrigin} → ${url}`);
  }
});

test('fetchImage：主機本身是 IP（含 IPv6 方括號、十進位／十六進位／八進位／省略寫法）→ 以 new URL() 正規化後判斷、不查 DNS、不連線', async () => {
  assert.equal(new URL('http://[::ffff:127.0.0.1]/').hostname, '[::ffff:7f00:1]', 'WHATWG 把內嵌 IPv4 正規化成十六進位');
  assert.equal(new URL('http://2130706433/').hostname, '127.0.0.1');
  assert.equal(new URL('http://0x7f.1/').hostname, '127.0.0.1');
  for (const url of [
    'http://127.0.0.1/a.png', 'http://2130706433/a.png', 'http://0x7f000001/a.png', 'http://0x7f.0.0.1/a.png', 'http://0177.0.0.1/a.png',
    'http://127.1/a.png', 'http://0/a.png', 'http://169.254.169.254/latest/meta-data', 'http://10.1.2.3:8080/a.png', 'http://192.168.1.1/a.png',
    'http://[::1]/a.png', 'http://[::]/a.png', 'http://[::ffff:127.0.0.1]/a.png', 'http://[0:0:0:0:0:ffff:7f00:1]/a.png',
    'http://[fe80::1]/a.png', 'http://[fd00::1]/a.png', 'http://[64:ff9b::7f00:1]/a.png', 'http://[2002:7f00:1::1]/a.png',
    'https://[2001:db8::1]/a.png', 'http://100.64.0.1/a.png', 'http://255.255.255.255/a.png',
  ]) {
    const { requestImpl, calls } = rerouter();
    const { lookup, asked } = dnsOf({});
    await assert.rejects(fetchImage(url, { lookup, requestImpl }), isCode('IMAGE_URL_BLOCKED'), url);
    assert.equal(asked.length, 0, url);
    assert.equal(calls.length, 0, url);
  }
});

test('fetchImage：主機是公開 IP → 不查 DNS 直接連那個 IP（https 不帶 servername；IPv6 的 Host 保留方括號；非預設埠保留）', async () => {
  const p = uniq('ip');
  routes.set(p, sendPng());
  const { lookup, asked } = dnsOf({});
  const a = rerouter();
  await fetchImage(`https://${PUBLIC_V4}${p}`, { lookup, requestImpl: a.requestImpl });
  assert.equal(a.calls[0].host, PUBLIC_V4);
  assert.equal(a.calls[0].servername, undefined);
  const b = rerouter();
  await fetchImage(`http://[2606:4700:4700::1111]:8080${p}`, { lookup, requestImpl: b.requestImpl });
  assert.equal(b.calls[0].host, '2606:4700:4700::1111');
  assert.equal(b.calls[0].family, 6);
  assert.equal(String(b.calls[0].port), '8080');
  assert.equal(b.calls[0].headers.Host, '[2606:4700:4700::1111]:8080');
  assert.equal(asked.length, 0);
});

test('fetchImage：非 http／https、帶帳密、localhost／*.localhost、不是網址 → IMAGE_URL_BLOCKED，不查 DNS、不連線', async () => {
  for (const url of [
    'ftp://img.example.com/a.png', 'file:///C:/Windows/win.ini', 'data:image/png;base64,AAAA', 'javascript:alert(1)', 'gopher://x/',
    'http://user:pw@img.example.com/a.png', 'http://user@img.example.com/a.png', 'http://localhost/a.png', 'http://LOCALHOST./a.png',
    'http://foo.localhost/a.png', 'not a url', '', null, 5,
  ]) {
    const { requestImpl, calls } = rerouter();
    const { lookup, asked } = dnsOf({ localhost: [PUBLIC_V4], 'foo.localhost': [PUBLIC_V4] });
    await assert.rejects(fetchImage(url, { lookup, requestImpl }), isCode('IMAGE_URL_BLOCKED'), String(url));
    assert.equal(asked.length + calls.length, 0, String(url));
  }
});

test('fetchImage：DNS 回內網、或多筆裡任一筆是內網／不是 IP → IMAGE_URL_BLOCKED；查不到或回空 → IMAGE_FETCH_FAILED；都不連線', async () => {
  for (const [addrs, code] of [
    [['10.0.0.5'], 'IMAGE_URL_BLOCKED'],
    [['127.0.0.1'], 'IMAGE_URL_BLOCKED'],
    [[PUBLIC_V4, '169.254.169.254'], 'IMAGE_URL_BLOCKED'],
    [['169.254.169.254', PUBLIC_V4], 'IMAGE_URL_BLOCKED'],
    [[PUBLIC_V4, '::1'], 'IMAGE_URL_BLOCKED'],
    [['2606:4700:4700::1111', 'fd00::1'], 'IMAGE_URL_BLOCKED'],
    [[PUBLIC_V4, 'not-an-ip'], 'IMAGE_URL_BLOCKED'],
    [[], 'IMAGE_FETCH_FAILED'],
    [undefined, 'IMAGE_FETCH_FAILED'],
  ]) {
    const { requestImpl, calls } = rerouter();
    const { lookup } = dnsOf({ 'img.example.com': addrs });
    await assert.rejects(fetchImage('http://img.example.com/a.png', { lookup, requestImpl }), isCode(code), JSON.stringify(addrs));
    assert.equal(calls.length, 0, JSON.stringify(addrs));
  }
});

test('fetchImage：轉址（301／302／303／307／308）每一跳重新檢查——轉到回送 IP、轉到解析成內網的主機、轉到非 http(s) 都擋', async () => {
  const cases = [
    [301, 'http://127.0.0.1/x.png', 'IMAGE_URL_BLOCKED'],
    [302, 'http://[::1]/x.png', 'IMAGE_URL_BLOCKED'],
    [303, 'http://internal.example/x.png', 'IMAGE_URL_BLOCKED'],
    [307, 'http://169.254.169.254/latest/meta-data/', 'IMAGE_URL_BLOCKED'],
    [308, 'file:///C:/Windows/win.ini', 'IMAGE_URL_BLOCKED'],
    [302, 'http://u:p@img.example.com/x.png', 'IMAGE_URL_BLOCKED'],
    [302, 'http://localhost/x.png', 'IMAGE_URL_BLOCKED'],
  ];
  for (const [status, location, code] of cases) {
    const p = uniq('redir');
    routes.set(p, (req, res) => { res.writeHead(status, { Location: location }); res.end('moved QZBODY'); });
    const { requestImpl, calls } = rerouter();
    const { lookup, asked } = dnsOf({ 'img.example.com': [PUBLIC_V4], 'internal.example': ['10.9.8.7'] });
    await assert.rejects(fetchImage(`http://img.example.com${p}`, { lookup, requestImpl }), isCode(code), `${status} → ${location}`);
    assert.equal(calls.length, 1, '被擋的那一跳沒有連線');
    if (location.includes('internal.example')) assert.deepEqual(asked, ['img.example.com', 'internal.example'], '每一跳重新查 DNS');
  }
});

test('fetchImage：最多 3 跳（第 3 跳之後拿到圖片成功、第 4 跳 → IMAGE_FETCH_FAILED）；沒有 Location → IMAGE_FETCH_FAILED', async () => {
  assert.equal(MAX_REDIRECTS, 3);
  const chain = (n) => {
    const base = uniq('chain');
    for (let i = 0; i < n; i++) {
      routes.set(`${base}-${i}`, (req, res) => { res.writeHead(302, { Location: `http://hop${i + 1}.example${base}-${i + 1}` }); res.end(); });
    }
    routes.set(`${base}-${n}`, sendPng());
    return base;
  };
  const names = { 'img.example.com': [PUBLIC_V4], 'hop1.example': ['1.1.1.1'], 'hop2.example': ['1.0.0.1'], 'hop3.example': ['8.8.4.4'], 'hop4.example': ['8.8.8.8'] };
  const ok = chain(3);
  const a = rerouter();
  const da = dnsOf(names);
  const r = await fetchImage(`http://img.example.com${ok}-0`, { lookup: da.lookup, requestImpl: a.requestImpl });
  assert.equal(r.width, 1200);
  assert.equal(a.calls.length, 4);
  assert.deepEqual(a.calls.map((c) => c.host), [PUBLIC_V4, '1.1.1.1', '1.0.0.1', '8.8.4.4'], '每一跳連到該跳驗過的 IP');
  assert.deepEqual(a.calls.map((c) => c.headers.Host), ['img.example.com', 'hop1.example', 'hop2.example', 'hop3.example']);
  assert.equal(r.host, 'img.example.com', '回傳的是原本的主機名');

  const tooMany = chain(4);
  const b = rerouter();
  await assert.rejects(fetchImage(`http://img.example.com${tooMany}-0`, { lookup: dnsOf(names).lookup, requestImpl: b.requestImpl }), isCode('IMAGE_FETCH_FAILED'));
  assert.equal(b.calls.length, 4, '第 4 次轉址不再跟');

  const noLoc = uniq('noloc');
  routes.set(noLoc, (req, res) => { res.writeHead(302); res.end(); });
  await assert.rejects(fetchImage(`http://img.example.com${noLoc}`, { lookup: dnsOf(names).lookup, requestImpl: rerouter().requestImpl }), isCode('IMAGE_FETCH_FAILED'));
});

test('fetchImage：同來源轉址保留 Referer；跨來源轉址、https → http 降級之後都去掉（之後的跳也不再帶）', async () => {
  const base = uniq('refchain');
  routes.set(`${base}-0`, (req, res) => { res.writeHead(302, { Location: `${base}-1` }); res.end(); });                         // 同來源（相對網址）
  routes.set(`${base}-1`, (req, res) => { res.writeHead(302, { Location: `https://cdn.example${base}-2` }); res.end(); });       // 跨來源
  routes.set(`${base}-2`, (req, res) => { res.writeHead(302, { Location: `https://img.example.com${base}-3` }); res.end(); });   // 回到原來源也不再帶
  routes.set(`${base}-3`, sendPng());
  const { requestImpl, calls } = rerouter();
  const { lookup } = dnsOf({ 'img.example.com': [PUBLIC_V4], 'cdn.example': ['1.1.1.1'] });
  await fetchImage(`https://img.example.com${base}-0`, { pageOrigin: 'https://page.example', lookup, requestImpl });
  assert.deepEqual(calls.map((c) => c.headers.Referer), ['https://page.example/', 'https://page.example/', undefined, undefined]);

  const down = uniq('down');
  routes.set(`${down}-0`, (req, res) => { res.writeHead(301, { Location: `http://img.example.com${down}-1` }); res.end(); });
  routes.set(`${down}-1`, sendPng());
  const d = rerouter();
  await fetchImage(`https://img.example.com${down}-0`, { pageOrigin: 'https://page.example', lookup, requestImpl: d.requestImpl });
  assert.deepEqual(d.calls.map((c) => c.headers.Referer), ['https://page.example/', undefined]);
  assert.deepEqual(d.calls.map((c) => c.protocol), ['https:', 'http:']);
});

test('fetchImage：超過 maxBytes——Content-Length 先擋、沒有長度的串流讀到一半中止 → IMAGE_TOO_LARGE；預設上限 3.5 MB', async () => {
  assert.equal(DEFAULT_MAX_BYTES, 3.5 * 1024 * 1024);
  assert.equal(DEFAULT_TIMEOUT_MS, 15000);
  const { lookup } = dnsOf({ 'img.example.com': [PUBLIC_V4] });
  const declared = uniq('declared');
  let wroteBody = false;
  routes.set(declared, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': DEFAULT_MAX_BYTES + 1 });
    res.write(SAMPLE.subarray(0, 100), () => { wroteBody = true; });
    // 不送完：下載器應看標頭就放棄
  });
  const t0 = Date.now();
  await assert.rejects(fetchImage(`http://img.example.com${declared}`, { lookup, requestImpl: rerouter().requestImpl, timeoutMs: 5000 }), isCode('IMAGE_TOO_LARGE'));
  assert.ok(Date.now() - t0 < 4000, '看到 Content-Length 就放棄，不等逾時');
  assert.ok(wroteBody !== undefined);

  const streamed = uniq('streamed');
  routes.set(streamed, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png' }); // chunked、沒有長度
    res.write(SAMPLE.subarray(0, 600));
    setTimeout(() => { if (!res.destroyed) res.write(Buffer.alloc(600)); }, 20);
    setTimeout(() => { if (!res.destroyed) res.end(Buffer.alloc(600)); }, 40);
  });
  await assert.rejects(fetchImage(`http://img.example.com${streamed}`, { lookup, requestImpl: rerouter().requestImpl, maxBytes: 1000 }), isCode('IMAGE_TOO_LARGE'));
  // 剛好等於上限可以
  const exact = uniq('exact');
  routes.set(exact, sendPng(SAMPLE));
  const r = await fetchImage(`http://img.example.com${exact}`, { lookup, requestImpl: rerouter().requestImpl, maxBytes: SAMPLE.length });
  assert.equal(r.bytes, SAMPLE.length);
});

test('fetchImage：非 200 → IMAGE_FETCH_FAILED、不是圖片 → IMAGE_UNSUPPORTED；錯誤不帶上游內容、網址、查詢字串', async () => {
  const { lookup } = dnsOf({ 'img.example.com': [PUBLIC_V4] });
  const notFound = uniq('nf-QZPATH');
  routes.set(notFound, (req, res) => { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('QZUPSTREAM secret body'); });
  const err = await fetchImage(`http://img.example.com${notFound}?k=QZQUERY`, { lookup, requestImpl: rerouter().requestImpl }).catch((e) => e);
  isCode('IMAGE_FETCH_FAILED')(err);
  assert.equal(err.status, 502);
  const dump = `${err.message} ${err.stack} ${JSON.stringify(err)} ${JSON.stringify(Object.entries(err))}`;
  for (const s of ['QZUPSTREAM', 'QZPATH', 'QZQUERY', 'img.example.com']) assert.ok(!dump.includes(s), `錯誤含 ${s}`);
  for (const status of [500, 204, 206]) {
    const p = uniq(`st${status}`);
    routes.set(p, (req, res) => { res.writeHead(status); res.end(); });
    await assert.rejects(fetchImage(`http://img.example.com${p}`, { lookup, requestImpl: rerouter().requestImpl }), isCode('IMAGE_FETCH_FAILED'), String(status));
  }
  const html = uniq('html');
  routes.set(html, (req, res) => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end('<html>QZUPSTREAM</html>'); });
  const e2 = await fetchImage(`http://img.example.com${html}`, { lookup, requestImpl: rerouter().requestImpl }).catch((e) => e);
  isCode('IMAGE_UNSUPPORTED')(e2);
  assert.ok(!`${e2.message}${JSON.stringify(e2)}`.includes('QZUPSTREAM'));
  // 連線錯誤（上游直接斷線）
  const reset = uniq('reset');
  routes.set(reset, (req) => { req.socket.destroy(); });
  await assert.rejects(fetchImage(`http://img.example.com${reset}`, { lookup, requestImpl: rerouter().requestImpl }), isCode('IMAGE_FETCH_FAILED'));
  // Content-Length 說 1000、只送 10 個位元組就斷線
  const short = uniq('short');
  routes.set(short, (req, res) => { res.writeHead(200, { 'Content-Length': 1000 }); res.write(SAMPLE.subarray(0, 10)); setTimeout(() => res.socket.destroy(), 20); });
  await assert.rejects(fetchImage(`http://img.example.com${short}`, { lookup, requestImpl: rerouter().requestImpl }), isCode('IMAGE_FETCH_FAILED'));
});

test('fetchImage：絕對期限——DNS 一直不回 → IMAGE_FETCH_TIMEOUT（504），不連線', async () => {
  const { requestImpl, calls } = rerouter();
  const t0 = Date.now();
  await assert.rejects(fetchImage('http://slow-dns.example/a.png', { lookup: dnsOf({ 'slow-dns.example': 'hang' }).lookup, requestImpl, timeoutMs: 300 }),
    (e) => isCode('IMAGE_FETCH_TIMEOUT')(e) && e.status === 504);
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(calls.length, 0);
});

test('fetchImage：絕對期限——上游每 100ms 才送幾個位元組（每次都有進度）→ 到期照樣 IMAGE_FETCH_TIMEOUT', async () => {
  const p = uniq('drip');
  let timer = null;
  routes.set(p, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': SAMPLE.length });
    let i = 0;
    timer = setInterval(() => {
      if (res.destroyed || i >= SAMPLE.length) { clearInterval(timer); return; }
      res.write(SAMPLE.subarray(i, i + 4));
      i += 4;
    }, 100);
  });
  const t0 = Date.now();
  await assert.rejects(fetchImage(`http://img.example.com${p}`, { lookup: dnsOf({ 'img.example.com': [PUBLIC_V4] }).lookup, requestImpl: rerouter().requestImpl, timeoutMs: 600 }),
    isCode('IMAGE_FETCH_TIMEOUT'));
  const took = Date.now() - t0;
  assert.ok(took >= 550 && took < 2500, `花了 ${took}ms`);
  clearInterval(timer);
});

test('fetchImage：絕對期限——三跳轉址各花 250ms（每一跳都沒超過、加起來超過）→ IMAGE_FETCH_TIMEOUT', async () => {
  const base = uniq('slowhop');
  for (let i = 0; i < 3; i++) {
    routes.set(`${base}-${i}`, (req, res) => setTimeout(() => { res.writeHead(302, { Location: `${base}-${i + 1}` }); res.end(); }, 250));
  }
  routes.set(`${base}-3`, (req, res) => setTimeout(() => sendPng()(req, res), 250));
  const { requestImpl, calls } = rerouter();
  await assert.rejects(fetchImage(`http://img.example.com${base}-0`, { lookup: dnsOf({ 'img.example.com': [PUBLIC_V4] }).lookup, requestImpl, timeoutMs: 600 }),
    isCode('IMAGE_FETCH_TIMEOUT'));
  assert.ok(calls.length >= 1 && calls.length <= 3, `連了 ${calls.length} 次`);
});

test('fetchImage：呼叫端的 signal——下載中中止、或一開始就已中止 → IMAGE_FETCH_ABORTED（沒有 HTTP 狀態），已中止的不查 DNS', async () => {
  const p = uniq('hold');
  routes.set(p, (req, res) => { res.writeHead(200, { 'Content-Type': 'image/png' }); res.write(SAMPLE.subarray(0, 10)); });
  const ctl = new AbortController();
  const pr = fetchImage(`http://img.example.com${p}`, { lookup: dnsOf({ 'img.example.com': [PUBLIC_V4] }).lookup, requestImpl: rerouter().requestImpl, signal: ctl.signal, timeoutMs: 5000 });
  setTimeout(() => ctl.abort(), 150);
  await assert.rejects(pr, (e) => isCode('IMAGE_FETCH_ABORTED')(e) && e.status === undefined);

  const pre = new AbortController();
  pre.abort();
  const { lookup, asked } = dnsOf({ 'img.example.com': [PUBLIC_V4] });
  await assert.rejects(fetchImage('http://img.example.com/a.png', { lookup, requestImpl: rerouter().requestImpl, signal: pre.signal }), isCode('IMAGE_FETCH_ABORTED'));
  assert.equal(asked.length, 0);
});

test('ImageError：固定訊息、不帶任何外部內容；代碼對應的 HTTP 狀態', () => {
  const table = { IMAGE_URL_BLOCKED: 400, IMAGE_TOO_LARGE: 413, IMAGE_UNSUPPORTED: 415, IMAGE_FETCH_FAILED: 502, IMAGE_FETCH_TIMEOUT: 504 };
  for (const [code, status] of Object.entries(table)) {
    const e = new ImageError(code);
    assert.equal(e.status, status, code);
    assert.equal(e.code, code);
    assert.ok(typeof e.message === 'string' && e.message.length > 0);
  }
  assert.equal(new ImageError('IMAGE_FETCH_ABORTED').status, undefined);
});
