'use strict';
// 暫定字幕（plans/imt-lite-live-interim.md）：音訊帶 interim:true、語音累積到 ≥ 500 ms 還沒切句 → 模擬一次暫定。
// 一般影片（plans/imt-lite-vod-speech.md）：音訊帶 vod:true 的會話（或 FAKE_WHISPER_SPAN=1）的 transcribing／result／error 帶 span、interim 帶 startSeq。
// 目標繁中（plans/yakuru-live-hant-retry.md）：最近一塊音訊帶 hant:true、而且文字含 HANS 時，result／interim 多 hantRetry。

const fs = require('node:fs');

const argv = process.argv.slice(2);
const env = process.env;
const MAX_LIFE_MS = 60000;
const SR = 16000;
setTimeout(() => process.exit(3), MAX_LIFE_MS).unref();

const argValue = (name) => { const i = argv.indexOf(name); return i === -1 ? undefined : argv[i + 1]; };
const log = (o) => { if (env.FAKE_WHISPER_LOG) fs.appendFileSync(env.FAKE_WHISPER_LOG, `${JSON.stringify({ pid: process.pid, aliveAt: Date.now(), ...o })}\n`); };
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForFile(f) {
  const end = Date.now() + MAX_LIFE_MS;
  while (!fs.existsSync(f)) { if (Date.now() > end) process.exit(3); await sleep(15); }
}

let mode = env.FAKE_WHISPER_MODE || 'ok';
if (env.FAKE_WHISPER_MODE_FILE && fs.existsSync(env.FAKE_WHISPER_MODE_FILE)) mode = fs.readFileSync(env.FAKE_WHISPER_MODE_FILE, 'utf8').trim();
const model = argValue('--model');
const device = argValue('--device');
log({ kind: 'launch', argv, mode, offline: env.HF_HUB_OFFLINE || null });

async function main() {
  out({ type: 'status', state: 'loading', model });
  await sleep(Number(env.FAKE_WHISPER_LOAD_MS || 30));
  if (mode === 'fatal-deps') { out({ type: 'fatal', code: 'WHISPER_DEPS_MISSING', reason: "ModuleNotFoundError: No module named 'faster_whisper'" }); process.exit(1); }
  if (mode === 'fatal-model') { out({ type: 'fatal', code: 'WHISPER_MODEL_MISSING', reason: 'LocalEntryNotFoundError: not cached' }); process.exit(1); }
  if (mode === 'fatal-load') { out({ type: 'fatal', code: 'WHISPER_LOAD_FAILED', reason: 'RuntimeError: x' }); process.exit(1); }
  if (mode === 'exit-loading') process.exit(1);
  const haas = argValue('--engine') === 'haas';
  if (mode === 'fatal-haas') { out({ type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'models: URLError' }); process.exit(1); }
  if (mode === 'fatal-haas-model') { out({ type: 'fatal', code: 'HAAS_MODEL_MISSING', reason: 'models' }); process.exit(1); }
  if (mode === 'fatal-haas-warmup') { out({ type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'warmup: http-500' }); process.exit(1); }
  if (mode === 'haas-probe' && haas) {
    const ids = await new Promise((resolve) => {
      const req = require('node:http').get(`${argValue('--haas-url')}/v1/models`, { agent: false, timeout: 1000 }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => { try { resolve((JSON.parse(body).data || []).map((d) => d.id)); } catch { resolve(null); } });
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    });
    if (ids === null) { out({ type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'models: URLError' }); process.exit(1); }
    if (!ids.includes(argValue('--haas-model'))) { out({ type: 'fatal', code: 'HAAS_MODEL_MISSING', reason: 'models' }); process.exit(1); }
  }
  const dev = haas ? 'haas' : mode === 'cpu' || device === 'cpu' ? 'cpu' : 'cuda';
  out({ type: 'ready', device: dev, computeType: haas ? null : dev === 'cuda' ? 'float16' : 'int8', loadMs: 30 });

  let segSession = null;
  let parts = [];
  let speechMs = 0;
  let floor = -1;
  let transcribed = 0;
  let curDevice = dev;
  let forcedLang = null;
  let langs = [];
  let utt = 1;
  let firstSent = null;
  let lastSent = null;
  let attempt = 0;
  let sawInterim = false;
  let sawVod = false;
  let curSeg = null;
  let hant = false;
  const hantField = (text) => (hant && text.includes('HANS')
    ? { hantRetry: text.includes('HANSKEEP') ? 'kept' : text.includes('HANSBAD') ? 'yes' : 'used' } : {});
  let firstPos = null;
  let lastPos = null;
  let endPos = null;
  const interimMode = env.FAKE_WHISPER_INTERIM || 'ok';
  const uttFields = () => (env.FAKE_WHISPER_UTT === '1' || sawInterim
    ? { uttId: utt, waitedMs: 0, ...(firstSent === null ? {} : { firstSentAt: firstSent }), ...(lastSent === null ? {} : { lastSentAt: lastSent }) } : {});
  const spanFields = () => {
    if (env.FAKE_WHISPER_SPAN === 'bad') return { span: { startSeq: -1, startMs: 0, endSeq: 0, endMs: 0 } };
    if (!(env.FAKE_WHISPER_SPAN === '1' || sawVod) || firstPos === null) return {};
    return { span: { startSeq: firstPos, startMs: 0, endSeq: lastPos[0], endMs: lastPos[1] } };
  };
  const queue = [];
  let waiting = null;
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      if (env.FAKE_WHISPER_RAW_LOG) fs.appendFileSync(env.FAKE_WHISPER_RAW_LOG, `${line}\n`);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.type === 'reset' && Number.isInteger(msg.session)) floor = Math.max(floor, msg.session);
      queue.push(msg);
    }
    if (waiting) { const w = waiting; waiting = null; w(); }
  });
  process.stdin.on('end', () => { queue.push({ type: 'eof' }); if (waiting) { const w = waiting; waiting = null; w(); } });
  const next = async () => { while (!queue.length) await new Promise((r) => { waiting = r; }); return queue.shift(); };

  async function transcribe(session, seq) {
    const text = parts.join('') || `QZSRC-${speechMs}`;
    const audioMs = speechMs;
    const extra = uttFields();
    const sp = spanFields();
    parts = [];
    speechMs = 0;
    utt += 1;
    firstSent = null;
    lastSent = null;
    firstPos = null;
    lastPos = null;
    const outRaw = out;
    const out2 = (o) => outRaw(o.type === 'result' ? { ...o, ...extra, ...sp }
      : o.type === 'error' ? { ...o, ...(extra.uttId ? { uttId: extra.uttId } : {}), ...sp }
        : o.type === 'transcribing' ? { ...o, ...sp } : o);
    return transcribeOut(out2, session, seq, text, audioMs);
  }
  function settled(session) {
    if (!sawVod) return;
    const pos = firstPos !== null ? [firstPos, 0] : endPos;
    if (pos) out({ type: 'settled', session, pos: { seq: pos[0], ms: pos[1] } });
  }

  async function interimOnce(session, seq) {
    attempt += 1;
    const n = attempt;
    out({ type: 'transcribing', session, seq, interim: true, attempt: n });
    log({ kind: 'interim', session, seq, attempt: n });
    if (interimMode === 'crash') process.exit(1);
    if (interimMode === 'hang') { setInterval(() => {}, 1000); await new Promise(() => {}); }
    if (interimMode === 'fail') { out({ type: 'interim-done', session, attempt: n, ok: false }); return; }
    out({ type: 'interim', session, seq, attempt: n, uttId: utt, text: parts.join('') || `QZSRC-${speechMs}`, language: haas ? 'ja' : 'ja',
      audioMs: speechMs, whisperMs: 3, device: curDevice, ...(firstSent === null ? {} : { firstSentAt: firstSent }), ...(lastSent === null ? {} : { lastSentAt: lastSent }),
      ...(firstPos === null ? {} : { startSeq: firstPos }), ...(haas ? { engine: 'haas' } : {}), ...hantField(parts.join('')) });
    out({ type: 'interim-done', session, attempt: n, ok: true });
  }

  async function transcribeOut(out, session, seq, text, audioMs) {
    out({ type: 'transcribing', session, seq });
    log({ kind: 'transcribe', session, seq, ms: audioMs });
    transcribed += 1;
    if (mode === 'crash-transcribe') process.exit(1);
    if (mode === 'fatal-transcribe') { out({ type: 'fatal', code: 'WHISPER_LOAD_FAILED', reason: 'RuntimeError: cpu rebuild failed' }); process.exit(1); }
    if (mode === 'hang-transcribe') { setInterval(() => {}, 1000); await new Promise(() => {}); }
    if (env.FAKE_WHISPER_HOLD_FILE) await waitForFile(env.FAKE_WHISPER_HOLD_FILE);
    if (env.FAKE_WHISPER_DELAY_MS) await sleep(Number(env.FAKE_WHISPER_DELAY_MS));
    if (mode === 'error-transcribe') { out({ type: 'error', session, seq, code: 'WHISPER_TRANSCRIBE_ERROR' }); return; }
    if (mode === 'haas-down') {
      if (transcribed >= 3) { out({ type: 'fatal', code: 'HAAS_UNAVAILABLE', reason: 'transcribe: URLError' }); process.exit(1); }
      out({ type: 'error', session, seq, code: 'WHISPER_TRANSCRIBE_ERROR' });
      return;
    }
    if (haas) {
      out({ type: 'result', session, seq, text, language: 'ja', languageProbability: 1, hint: null,
        detectedLanguage: 'ja', detectedProbability: 1, redetected: false, audioMs, whisperMs: 5, engine: 'haas', device: 'haas' });
      return;
    }
    if (mode === 'degrade' && transcribed === 1 && curDevice === 'cuda') { curDevice = 'cpu'; out({ type: 'device', device: 'cpu', computeType: 'int8' }); }
    const language = forcedLang || (text.startsWith('EN:') ? 'en' : 'ja');
    const languageProbability = forcedLang ? 1 : (text.includes('LOWP') ? 0.3 : 0.95);
    const re = !forcedLang && langs.length && !langs.includes(language) && languageProbability < 0.8 ? langs[0] : null;
    out({ type: 'result', session, seq, text, language: re || language, languageProbability: re ? 1 : languageProbability, hint: re || forcedLang,
      detectedLanguage: language, detectedProbability: languageProbability, redetected: !!re, audioMs, whisperMs: 5, device: curDevice, ...hantField(text) });
  }

  for (;;) {
    const msg = await next();
    if (msg.type === 'eof' || msg.type === 'shutdown') {
      if (env.FAKE_WHISPER_IGNORE_SHUTDOWN === '1') { setInterval(() => {}, 1000); await new Promise(() => {}); }
      break;
    }
    if (msg.type === 'reset') {
      log({ kind: 'reset', session: msg.session });
      if (segSession !== null && segSession <= floor) { parts = []; speechMs = 0; utt += 1; firstSent = null; lastSent = null; firstPos = null; lastPos = null; curSeg = null; }
      continue;
    }
    if (msg.type === 'flush') {
      log({ kind: 'flush', session: msg.session, seg: msg.seg });
      if (msg.session === segSession && msg.seg === curSeg && msg.session > floor) {
        if (speechMs > 0) await transcribe(msg.session, endPos ? endPos[0] : 0);
        settled(msg.session);
      }
      continue;
    }
    if (msg.type !== 'audio') continue;
    const { session, seq } = msg;
    if (mode === 'hang-audio') { setInterval(() => {}, 1000); await new Promise(() => {}); }
    if (session <= floor) { out({ type: 'ack', session, seq }); continue; }
    const raw = Buffer.from(msg.pcmBase64 || '', 'base64');
    forcedLang = typeof msg.language === 'string' ? msg.language : null;
    langs = Array.isArray(msg.languages) ? msg.languages : [];
    hant = msg.hant === true;
    log({ kind: 'audio', session, seq, bytes: raw.length, ...(forcedLang ? { language: forcedLang } : {}), ...(langs.length ? { languages: langs } : {}), ...(msg.interim === true ? { interim: true } : {}),
      ...(msg.vod === true ? { vod: true } : {}), ...(Number.isInteger(msg.seg) ? { seg: msg.seg } : {}), ...(msg.hant === true ? { hant: true } : {}) });
    if (segSession !== session) { segSession = session; parts = []; speechMs = 0; utt += 1; firstSent = null; lastSent = null; sawInterim = false; sawVod = false; firstPos = null; lastPos = null; curSeg = null; endPos = null; }
    if (msg.interim === true) sawInterim = true;
    if (msg.vod === true) sawVod = true;
    if (Number.isInteger(msg.seg)) {
      if (curSeg !== null && msg.seg !== curSeg && speechMs > 0) await transcribe(session, seq);
      curSeg = msg.seg;
    }
    const silent = raw.every((b) => b === 0);
    const ms = Math.round((raw.length / 2) * 1000 / SR);
    endPos = [seq, ms];
    out({ type: 'ack', session, seq });
    if (silent) {
      if (speechMs > 0) await transcribe(session, seq);
      settled(session);
      continue;
    }
    if (raw.subarray(0, 7).toString('latin1') === 'QZTEXT:') {
      const end = raw.indexOf(0x7c, 7);
      if (end !== -1 && end < 400) parts.push(raw.subarray(7, end).toString('utf8'));
    }
    speechMs += ms;
    if (firstPos === null) firstPos = seq;
    lastPos = [seq, ms];
    if (Number.isFinite(msg.sentAt)) { if (firstSent === null) firstSent = msg.sentAt; lastSent = msg.sentAt; }
    if (speechMs >= 5000) await transcribe(session, seq);
    else if (msg.interim === true && speechMs >= 500) await interimOnce(session, seq);
    settled(session);
  }
  process.exit(0);
}

main();
