'use strict';
// 假的漫畫偵測／漫畫畫法行程（替代 render/manga_detect.py、render/manga_render.py，協定相同）：stdin 讀一行 JSON，stdout 回一行 JSON。
// 第一個參數決定扮哪一支：detect｜render。
//
// 偵測（detect）由 FAKE_MANGA_DETECT 決定：
//   manga（預設）：{ok, version, manga:true, why:null, regions（FAKE_MANGA_REGIONS 塊，預設 3）, marked（原圖後面接 QZMARKED 的位元組：
//                  標頭、寬高同原圖，雜湊不同——看得出送給 Claude 的是標號圖）, ms:5}
//   not-manga：{ok, version, manga:false, why:FAKE_MANGA_WHY（預設 color）, regions:[], marked:null}
//   version：照 manga 回，但 version 是 detect-v0（版本不符）
//   bad-regions：manga:true 但第 1 塊的 box 超出圖片
//   hang：不回應（PID 寫到 FAKE_MANGA_PIDFILE），等著被結束｜crash：什麼都不印、結束碼 3｜garbage：回一行不是 JSON 的字
//   error:<CODE>：回 {ok:false, code:CODE, reason:'fake'}
// 畫法（render）由 FAKE_MANGA_RENDER 決定：
//   ok（預設）：原圖照樣回傳，stats＝{items, regions（FAKE_MANGA_REGIONS）, drawn, missed:0, unmatched:0, detector:'detect-v3'}
//             併上 FAKE_MANGA_STATS（JSON；可蓋掉上面的值，例如 {"missed":1,"tooLong":1}）
//   version：stats.detector 是 detect-v0｜hang｜crash｜error:<CODE>：同偵測
// FAKE_MANGA_LOG：每次請求追加一行 { kind:'detect'|'render', width, height, mediaType, imageBytes, items?（render 收到的 [{id,dst}]）, targetLang? }。
const fs = require('node:fs');

const role = process.argv[2] === 'render' ? 'render' : 'detect';
const mode = (role === 'render' ? process.env.FAKE_MANGA_RENDER : process.env.FAKE_MANGA_DETECT) || (role === 'render' ? 'ok' : 'manga');
if (process.env.FAKE_MANGA_PIDFILE) fs.writeFileSync(process.env.FAKE_MANGA_PIDFILE, String(process.pid));

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  const i = buf.indexOf('\n');
  if (i === -1) return;
  const line = buf.slice(0, i);
  buf = '';
  handle(line);
});

function regionsFor(n, W, H) {
  // 每塊 8×20，一排一排往下放（測試圖夠大：1200×800 的 image-sample.png）
  const perRow = Math.max(1, Math.floor((W - 2) / 10));
  return Array.from({ length: n }, (_, k) => {
    const x1 = 1 + (k % perRow) * 10;
    const y1 = 1 + Math.floor(k / perRow) * 24;
    return { id: k + 1, box: [x1, Math.min(y1, H - 21), x1 + 8, Math.min(y1, H - 21) + 20], dir: k % 2 ? 'h' : 'v', kind: k % 3 === 2 ? 'free' : 'bubble', font: 12 };
  });
}

function handle(line) {
  let req;
  try { req = JSON.parse(line); } catch { req = null; }
  const image = Buffer.from((req && req.imageBase64) || '', 'base64');
  if (req && process.env.FAKE_MANGA_LOG) {
    fs.appendFileSync(process.env.FAKE_MANGA_LOG, `${JSON.stringify({
      kind: role, width: req.width, height: req.height, mediaType: req.mediaType, imageBytes: image.length,
      ...(role === 'render' ? { items: req.items, targetLang: req.targetLang } : {}),
    })}\n`);
  }
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  if (mode === 'hang') { setInterval(() => {}, 1000); return; }
  if (mode === 'crash') { process.exitCode = 3; return; }
  if (mode === 'garbage') { process.stdout.write('not json\n'); return; }
  if (mode.startsWith('error:')) { out({ ok: false, code: mode.slice(6), reason: 'fake' }); return; }
  const n = Number(process.env.FAKE_MANGA_REGIONS || 3);
  if (role === 'detect') {
    const version = mode === 'version' ? 'detect-v0' : 'detect-v3';
    if (mode === 'not-manga') {
      out({ ok: true, version, manga: false, why: process.env.FAKE_MANGA_WHY || 'color', regions: [], marked: null, ms: 3 });
      return;
    }
    const regions = regionsFor(n, req.width, req.height);
    if (mode === 'bad-regions') regions[0].box = [0, 0, req.width + 5, 10];
    const marked = Buffer.concat([image, Buffer.from('QZMARKED')]);
    out({ ok: true, version, manga: true, why: null, regions, marked: { mediaType: req.mediaType, base64: marked.toString('base64') }, ms: 5 });
    return;
  }
  const items = Array.isArray(req.items) ? req.items : [];
  const stats = {
    items: items.length, regions: n, drawn: items.length, missed: 0, unmatched: 0, tooLong: 0, unrenderable: 0,
    detector: mode === 'version' ? 'detect-v0' : 'detect-v3', ...JSON.parse(process.env.FAKE_MANGA_STATS || '{}'),
  };
  out({ ok: true, mediaType: req.mediaType, base64: req.imageBase64, width: req.width, height: req.height, stats });
}
