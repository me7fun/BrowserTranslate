'use strict';
// 直播字幕延遲重播工具（開發用；plans/imt-lite-live-interim.md 修訂 2 第 5 條）：把同一個 WAV 照真實速度切成 0.5 秒一塊，
//
//
// 快速模式另記沿用暫定（plans/imt-lite-plamo-quality.md 包 5）：伺服器在 metrics:true 的會話給定稿項目 reused／plamoMs，

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = SAMPLE_RATE / 2;
const POLL_WAIT_MS = 1500;
const READY_TIMEOUT_MS = 10 * 60 * 1000;
const GATE = Object.freeze({ endP50: 150, endP90: 400, firstCharSaving: 1000 });

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function parseWav(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('不是 WAV 檔（RIFF/WAVE）');
  let fmt = null;
  let data = null;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('ascii', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    const body = p + 8;
    if (id === 'fmt ') fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    else if (id === 'data') data = buf.subarray(body, Math.min(buf.length, body + size));
    p = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV 少了 fmt 或 data');
  if ((fmt.format !== 1 && fmt.format !== 0xfffe) || fmt.bits !== 16) throw new Error('只支援 16-bit PCM 的 WAV');
  if (!fmt.channels || !fmt.sampleRate) throw new Error('WAV 的聲道數或取樣率不對');
  const n = Math.floor(data.length / 2);
  const samples = new Int16Array(n);
  for (let i = 0; i < n; i++) samples[i] = data.readInt16LE(i * 2);
  return { sampleRate: fmt.sampleRate, channels: fmt.channels, samples };
}

function toPcm16k({ sampleRate, channels, samples }) {
  const frames = Math.floor(samples.length / channels);
  const mono = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += samples[f * channels + c];
    mono[f] = s / channels;
  }
  let out;
  if (sampleRate === SAMPLE_RATE) out = mono;
  else {
    const m = Math.floor(frames * SAMPLE_RATE / sampleRate);
    out = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const x = i * sampleRate / SAMPLE_RATE;
      const a = Math.floor(x);
      const b = Math.min(frames - 1, a + 1);
      out[i] = mono[a] + (mono[b] - mono[a]) * (x - a);
    }
  }
  const buf = Buffer.alloc(out.length * 2);
  for (let i = 0; i < out.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(out[i]))), i * 2);
  return buf;
}

function chunkPcm(pcm, tailSec = 0) {
  const bytes = CHUNK_SAMPLES * 2;
  const total = pcm.length + Math.round(tailSec * SAMPLE_RATE) * 2;
  const padded = Buffer.alloc(Math.ceil(total / bytes) * bytes);
  pcm.copy(padded, 0);
  const out = [];
  for (let i = 0; i < padded.length; i += bytes) out.push(padded.subarray(i, i + bytes).toString('base64'));
  return out;
}

function percentile(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.max(0, Math.ceil((p / 100) * v.length) - 1)];
}
const stat = (values) => {
  const v = values.filter((x) => Number.isFinite(x));
  return { n: v.length, p50: percentile(v, 50), p90: percentile(v, 90) };
};

function createCollector() {
  const utts = new Map();
  let interimUpdates = 0;
  let unnumbered = 0;
  const rec = (id) => { if (!utts.has(id)) utts.set(id, { uttId: id }); return utts.get(id); };
  return {
    add(json, now) {
      if (!json || typeof json !== 'object') return;
      const it = json.interim;
      if (it && Number.isInteger(it.uttId) && typeof it.src === 'string' && it.src.trim()) {
        const r = rec(it.uttId);
        interimUpdates += 1;
        if (r.firstInterimAt === undefined) r.firstInterimAt = now;
        if (r.firstSentAt === undefined && Number.isFinite(it.firstSentAt)) r.firstSentAt = it.firstSentAt;
      }
      for (const x of Array.isArray(json.items) ? json.items : []) {
        if (!Number.isInteger(x.uttId)) { unnumbered += 1; continue; }
        const r = rec(x.uttId);
        if (r.finalAt !== undefined) continue;
        r.finalAt = now;
        if (Number.isFinite(x.firstSentAt)) r.firstSentAt = x.firstSentAt;
        if (Number.isFinite(x.lastSentAt)) r.lastSentAt = x.lastSentAt;
        if (Number.isFinite(x.waitedMs)) r.waitedMs = x.waitedMs;
        r.error = typeof x.error === 'string' && x.error ? x.error : null;
        r.skipped = x.skipped === true;
        r.shown = !r.error && (r.skipped ? x.reason === 'target-lang' && String(x.src || '').trim() !== '' : String(x.dst || '').trim() !== '');
        r.srcChars = String(x.src || '').length;
        r.dstChars = String(x.dst || '').length;
        // 快速模式的沿用暫定（plans/imt-lite-plamo-quality.md 包 5；伺服器只對 metrics:true 的會話給）
        if (typeof x.reused === 'boolean') r.reused = x.reused;
        if (Number.isFinite(x.plamoMs)) r.plamoMs = x.plamoMs;
      }
    },
    rows: () => [...utts.values()].sort((a, b) => a.uttId - b.uttId).map(rowOf),
    counts: () => ({ interimUpdates, unnumbered }),
  };
}

function rowOf(r) {
  const row = { ...r };
  const shownAt = r.shown ? r.finalAt : undefined;
  const first = [r.firstInterimAt, shownAt].filter(Number.isFinite);
  if (Number.isFinite(r.firstSentAt) && first.length) row.firstCharMs = Math.min(...first) - r.firstSentAt;
  if (Number.isFinite(r.firstSentAt) && Number.isFinite(shownAt)) row.audioToFinalMs = shownAt - r.firstSentAt;
  if (Number.isFinite(r.lastSentAt) && Number.isFinite(shownAt)) row.endToFinalMs = shownAt - r.lastSentAt;
  if (Number.isFinite(r.firstInterimAt) && Number.isFinite(shownAt)) row.earlyMs = shownAt - r.firstInterimAt;
  return row;
}

function summarize(rows) {
  const shown = rows.filter((r) => r.shown);
  return {
    utts: rows.length,
    finals: rows.filter((r) => r.finalAt !== undefined).length,
    shown: shown.length,
    errors: rows.filter((r) => r.error).length,
    withInterim: shown.filter((r) => r.firstInterimAt !== undefined).length,
    interimOnly: rows.filter((r) => r.firstInterimAt !== undefined && r.finalAt === undefined).length,
    firstCharMs: stat(shown.map((r) => r.firstCharMs)),
    audioToFinalMs: stat(shown.map((r) => r.audioToFinalMs)),
    endToFinalMs: stat(shown.map((r) => r.endToFinalMs)),
    earlyMs: stat(shown.map((r) => r.earlyMs)),
    waitedMs: stat(rows.filter((r) => r.finalAt !== undefined).map((r) => r.waitedMs)),
    reuse: reuseOf(shown),
  };
}

function reuseOf(shown) {
  const known = shown.filter((r) => typeof r.reused === 'boolean');
  if (!known.length) return null;
  const reused = known.filter((r) => r.reused);
  return {
    reused: reused.length,
    shown: known.length,
    ratio: reused.length / known.length,
    reusedPlamoMs: stat(reused.map((r) => r.plamoMs)),
    otherPlamoMs: stat(known.filter((r) => !r.reused).map((r) => r.plamoMs)),
  };
}

function compare(off, on) {
  const d = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a - b : null);
  const endP50 = d(on.endToFinalMs.p50, off.endToFinalMs.p50);
  const endP90 = d(on.endToFinalMs.p90, off.endToFinalMs.p90);
  const saving = d(off.audioToFinalMs.p50, on.firstCharMs.p50);
  return {
    endToFinalP50DeltaMs: endP50,
    endToFinalP90DeltaMs: endP90,
    firstCharSavingP50Ms: saving,
    gate: {
      endP50: endP50 === null ? null : endP50 <= GATE.endP50,
      endP90: endP90 === null ? null : endP90 <= GATE.endP90,
      firstChar: saving === null ? null : saving >= GATE.firstCharSaving,
    },
  };
}

function formatSummary(name, s) {
  const f = (x) => (x.n ? `P50 ${x.p50} / P90 ${x.p90}（${x.n} 句）` : '—');
  return [
    `[${name}] 語段 ${s.utts}、定稿 ${s.finals}（有字 ${s.shown}、錯誤 ${s.errors}）、有暫定的定稿 ${s.withInterim}、只有暫定沒有定稿 ${s.interimOnly}`,
    `  音訊到首字   ${f(s.firstCharMs)}`,
    `  音訊到定稿   ${f(s.audioToFinalMs)}`,
    `  句尾到定稿   ${f(s.endToFinalMs)}`,
    `  暫定提早     ${f(s.earlyMs)}`,
    `  waitedMs     ${f(s.waitedMs)}`,
    ...(s.reuse ? [`  沿用暫定 ${s.reuse.reused} 句（佔有字定稿的 ${Math.round(s.reuse.ratio * 100)}%）、沿用句的 plamoMs ${f(s.reuse.reusedPlamoMs)}、未沿用句的 plamoMs ${f(s.reuse.otherPlamoMs)}`] : []),
  ].join('\n');
}

function formatCompare(c) {
  const v = (ok) => (ok === null ? '資料不足' : ok ? '通過' : '未通過');
  return [
    `[比較] 句尾到定稿 P50 增加 ${c.endToFinalP50DeltaMs} ms（門檻 ≤ ${GATE.endP50}：${v(c.gate.endP50)}）`,
    `       句尾到定稿 P90 增加 ${c.endToFinalP90DeltaMs} ms（門檻 ≤ ${GATE.endP90}：${v(c.gate.endP90)}）`,
    `       音訊到首字（開）比音訊到定稿（關）P50 少 ${c.firstCharSavingP50Ms} ms（門檻 ≥ ${GATE.firstCharSaving}：${v(c.gate.firstChar)}）`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function request({ port, token, method = 'POST', pathname, body, timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = { Host: `127.0.0.1:${port}`, 'X-Token': token };
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = payload.length; }
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { json = undefined; }
        resolve({ status: res.statusCode, json });
      });
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('請求逾時')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
const errorOf = (r) => (r.json && r.json.error && r.json.error.code) || `HTTP ${r.status}`;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

async function runOnce({ port, token, chunks, interim, targetLang = 'zh-TW', speed = 1, settleSec = 8, log = () => {} }) {
  const start = await request({ port, token, pathname: '/translate/live/start', body: { targetLang, metrics: true, ...(interim ? { interim: true } : {}) } });
  if (start.status !== 200 || !start.json || !start.json.sessionId) throw new Error(`/start 失敗：${errorOf(start)}`);
  const sessionId = start.json.sessionId;
  const poll = (extra) => request({ port, token, pathname: '/translate/live/poll', body: { sessionId, ...extra }, timeoutMs: POLL_WAIT_MS + 10000 });
  let polling = false;
  try {
    const until = Date.now() + READY_TIMEOUT_MS;
    for (;;) {
      const r = await poll({ after: 0, waitMs: 0 });
      if (r.status !== 200) throw new Error(`/poll 失敗：${errorOf(r)}`);
      if (r.json.state === 'ready') break;
      if (r.json.state === 'error') throw new Error(`直播字幕錯誤：${r.json.errorCode}`);
      if (Date.now() > until) throw new Error('等語音模型就緒逾時');
      await sleep(200);
    }
    if (interim) {
      const r = await poll({ after: 0, waitMs: 0 });
      if (!('interimRev' in (r.json || {}))) throw new Error('伺服器沒有啟用暫定字幕（設定頁的「邊講邊出字」要先打開，或伺服器是舊版）');
    }
    log(`${interim ? '開' : '關'}暫定：送 ${chunks.length} 塊（${chunks.length / 2} 秒，${speed} 倍速）`);
    const col = createCollector();
    let cursor = 0;
    let rev;
    polling = true;
    let pollError = null;
    const pollLoop = (async () => {
      while (polling) {
        const r = await poll({ after: cursor, waitMs: POLL_WAIT_MS, ...(rev === undefined ? {} : { interimRev: rev }) });
        const now = Date.now();
        if (r.status !== 200) throw new Error(`/poll 失敗：${errorOf(r)}`);
        col.add(r.json, now);
        if (Number.isInteger(r.json.cursor) && r.json.cursor > cursor) cursor = r.json.cursor;
        if (Number.isInteger(r.json.interimRev)) rev = r.json.interimRev;
        if (r.json.state === 'error') throw new Error(`直播字幕錯誤：${r.json.errorCode}`);
      }
    })().catch((e) => { pollError = e; });
    const t0 = Date.now();
    let dropped = 0;
    for (let i = 0; i < chunks.length; i++) {
      if (pollError) break;
      const due = t0 + (i * 500) / speed;
      if (due > Date.now()) await sleep(due - Date.now());
      const r = await request({ port, token, pathname: '/translate/live/chunk', body: { sessionId, seq: i, sampleRate: SAMPLE_RATE, pcmBase64: chunks[i] } });
      if (r.status !== 202) throw new Error(`/chunk 失敗：${errorOf(r)}`);
      if (!r.json.accepted) dropped += 1;
    }
    if (!pollError) await sleep(settleSec * 1000);
    polling = false;
    await pollLoop;
    if (pollError) throw pollError;
    const rows = col.rows();
    return { rows, summary: summarize(rows), counts: { ...col.counts(), chunks: chunks.length, notAccepted: dropped } };
  } finally {
    polling = false;
    await request({ port, token, pathname: '/translate/live/stop', body: { sessionId } }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { runs: ['off', 'on'], target: 'zh-TW', speed: 1, tailSec: 3, settleSec: 8 };
  const num = (v, k) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) throw new Error(`${k} 必須是數字`); return n; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--wav') { o.wav = v; i++; }
    else if (a === '--runs') { o.runs = String(v || '').split(',').filter(Boolean); i++; }
    else if (a === '--port') { o.port = num(v, a); i++; }
    else if (a === '--config') { o.config = v; i++; }
    else if (a === '--target') { o.target = v; i++; }
    else if (a === '--speed') { o.speed = num(v, a) || 1; i++; }
    else if (a === '--tail-sec') { o.tailSec = num(v, a); i++; }
    else if (a === '--settle-sec') { o.settleSec = num(v, a); i++; }
    else if (a === '--out') { o.out = v; i++; }
    else throw new Error(`不認得的參數：${a}`);
  }
  if (!o.wav) throw new Error('要給 --wav <檔案>');
  if (!o.runs.length || o.runs.some((r) => r !== 'on' && r !== 'off')) throw new Error('--runs 只能是 on、off（逗號分隔）');
  return o;
}

function readServerConfig(configPath) {
  let p = configPath;
  if (!p) {
    const { dataDirFromEnv } = require('../data-dir');
    p = path.join(dataDirFromEnv({ programDir: path.join(__dirname, '..') }).dir, 'config.json');
  }
  const cfg = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
  if (typeof cfg.token !== 'string' || !cfg.token) throw new Error('設定檔裡沒有通行碼');
  return { token: cfg.token, port: Number.isInteger(cfg.port) ? cfg.port : 8787 };
}

async function main(argv = process.argv.slice(2), out = console) {
  let o;
  try { o = parseArgs(argv); } catch (e) {
    out.error(`${e.message}\n用法：node tools/live-bench.js --wav <檔> [--runs off,on] [--port <埠>] [--config <config.json>] [--target zh-TW] [--speed 1] [--tail-sec 3] [--settle-sec 8] [--out <結果.json>]`);
    return 2;
  }
  const { token, port: cfgPort } = readServerConfig(o.config);
  const port = o.port || cfgPort;
  const wav = parseWav(fs.readFileSync(o.wav));
  const chunks = chunkPcm(toPcm16k(wav), o.tailSec);
  const result = { wav: path.basename(o.wav), seconds: chunks.length / 2, speed: o.speed, target: o.target, runs: {} };
  for (const name of o.runs) {
    const r = await runOnce({ port, token, chunks, interim: name === 'on', targetLang: o.target, speed: o.speed, settleSec: o.settleSec, log: (m) => out.log(m) });
    result.runs[name] = r;
    out.log(formatSummary(name === 'on' ? '開暫定' : '關暫定', r.summary));
  }
  if (result.runs.on && result.runs.off) {
    result.compare = compare(result.runs.off.summary, result.runs.on.summary);
    out.log(formatCompare(result.compare));
  }
  if (o.out) {
    fs.writeFileSync(o.out, `${JSON.stringify(result, null, 2)}\n`);
    out.log(`結果寫到 ${path.basename(o.out)}`);
  }
  return 0;
}

module.exports = {
  SAMPLE_RATE, CHUNK_SAMPLES, GATE,
  parseWav, toPcm16k, chunkPcm, percentile, createCollector, rowOf, summarize, compare, formatSummary, formatCompare,
  runOnce, parseArgs, readServerConfig, main,
};

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(`失敗：${e.message}`); process.exitCode = 1; });
}
