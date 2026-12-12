'use strict';
// 測試用假 Whisper worker：Node 實作 live/whisper_worker.py 的同一套 JSON lines 協定（不載入任何模型）。
// 引數：--model <名稱> --device <auto|cpu|cuda>（live-whisper.js 附加）。
//
// 切句模擬（取代 Silero VAD）：全為 0 的音訊塊＝靜音，其他＝語音。語音塊累積起來，遇到靜音塊、或累積滿 5 秒（同 worker 的 MAX_UTTERANCE_S），
//   就切成一段轉文字。文字：各語音塊的位元組開頭若是「QZTEXT:xxx|」（xxx 是 UTF-8）就取 xxx 串起來，否則是 `QZSRC-<毫秒>`。
//
// 語言：音訊帶 language 就照它；否則「偵測」（見 transcribe）；帶 languages 時模擬 0.11.2 重轉（低信心且不在清單 → 清單第一個）。
// 環境變數：
//   FAKE_WHISPER_LOG        每次啟動記 { kind:'launch', pid, argv, offline（HF_HUB_OFFLINE）}；每塊音訊記 { kind:'audio', session, seq, bytes, language?, languages? }；
//                           每段記 { kind:'transcribe', session, seq, ms }；reset 記 { kind:'reset', session }（不寫音訊內容）
//   FAKE_WHISPER_MODE       ok（預設）｜cpu（ready 回 device:cpu）｜fatal-deps｜fatal-model｜fatal-load｜exit-loading（載入中以 1 結束）｜
//                           crash-transcribe（轉第一段時以 1 結束）｜hang-transcribe（送出 transcribing 後不回）｜
//                           fatal-transcribe（轉第一段時送 fatal WHISPER_LOAD_FAILED 後以 1 結束：模擬降級到 CPU 也建不起來）｜
//                           hang-audio（收到第一塊音訊就卡住：不 ack、不送 transcribing，模擬 VAD 卡死）｜
//                           error-transcribe（每段回 error）｜degrade（第一段先送 device:cpu 再回結果）
//                           Haas（啟動引數帶 --engine haas 時；ready 的 device 是 haas、每筆結果是 ja＋engine:'haas'、不看 language／languages）：
//                           fatal-haas（載入時 fatal HAAS_UNAVAILABLE）｜fatal-haas-model（HAAS_MODEL_MISSING）｜
//                           fatal-haas-warmup（HAAS_UNAVAILABLE，reason 以 warmup 開頭）｜
//                           haas-down（前兩段回 error，第三段送 fatal HAAS_UNAVAILABLE 後以 1 結束：模擬連續 3 段失敗）｜
//                           haas-probe（同真的 worker：載入時 GET --haas-url 的 /v1/models 一次；連不上 → fatal HAAS_UNAVAILABLE、
//                           沒有 --haas-model → fatal HAAS_MODEL_MISSING；有才 ready）
//   FAKE_WHISPER_MODE_FILE  這個檔存在時改用檔案內容當模式（啟動時讀；測重啟後換行為）
//   FAKE_WHISPER_LOAD_MS    loading → ready 之間等多久（預設 30）
//   FAKE_WHISPER_HOLD_FILE  每段轉文字前等這個檔出現（transcribing 已送出）
//   FAKE_WHISPER_DELAY_MS   每段轉文字前等多久
//   FAKE_WHISPER_IGNORE_SHUTDOWN  1＝收到 shutdown／stdin 結束也不結束（只能被殺掉；測關機期限）
// 暫定字幕（plans/imt-lite-live-interim.md）：音訊帶 interim:true、語音累積到 ≥ 500 ms 還沒切句 → 模擬一次暫定：
//   transcribing{interim:true,attempt} → interim{uttId,text,...} → interim-done{attempt,ok:true}（文字同定稿的規則，只到目前為止）。
//   FAKE_WHISPER_INTERIM    ok（預設）｜fail（transcribing 後直接 interim-done ok:false）｜hang（transcribing 後卡住）｜crash（transcribing 後以 1 結束）
//   FAKE_WHISPER_UTT        1＝每段 result 都帶 uttId／waitedMs／firstSentAt／lastSentAt（同真的新版 worker）；沒設時只有送過 interim:true 的會話才帶
//   語段編號 uttId 行程內遞增：送出一段、換會話、reset 都換下一個號碼（同真的 worker）。log 的 audio 紀錄多 interim:true（有帶時）
// 一般影片（plans/imt-lite-vod-speech.md）：音訊帶 vod:true 的會話（或 FAKE_WHISPER_SPAN=1）的 transcribing／result／error 帶
//   span（語段第一塊語音的開頭到最後一塊語音的結尾）、interim 帶 startSeq；vod 會話每塊處理完送 settled（講話中＝語段第一塊的開頭、
//   沒在講＝最後一塊的結尾）。音訊帶 seg 且和上一塊不同 → 先把進行中的語音切成一段；{"type":"flush","session","seg"} 只在
//   目前是同一段時切。log 的 audio 紀錄多 vod／seg（有帶時），flush 記 { kind:'flush', session, seg }。
// 目標繁中（plans/yakuru-live-hant-retry.md）：最近一塊音訊帶 hant:true、而且文字含 HANS 時，result／interim 多 hantRetry：
//   含 HANSKEEP → 'kept'；含 HANSBAD → 'yes'（不合法的值，測 manager 不轉）；其他 → 'used'。log 的 audio 紀錄多 hant:true（有帶時）
//   FAKE_WHISPER_SPAN        1＝一律帶 span；bad＝帶不合法的 span（startSeq:-1）
//   FAKE_WHISPER_RAW_LOG     每一行 stdin 原樣附加到這個檔（測「寫出的 JSON 逐字相同」）
// 所有「掛著」的情況最多活 60 秒。

const fs = require('node:fs');

const argv = process.argv.slice(2);
const env = process.env;
const MAX_LIFE_MS = 60000;
const SR = 16000;
setTimeout(() => process.exit(3), MAX_LIFE_MS).unref();

const argValue = (name) => { const i = argv.indexOf(name); return i === -1 ? undefined : argv[i + 1]; };
const log = (o) => { if (env.FAKE_WHISPER_LOG) fs.appendFileSync(env.FAKE_WHISPER_LOG, `${JSON.stringify({ pid: process.pid, ...o })}\n`); };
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
  let parts = [];     // 累積的語音塊文字
  let speechMs = 0;
  let floor = -1;
  let transcribed = 0;
  let curDevice = dev;
  let forcedLang = null;  // 最近一塊音訊帶的 language（切出來的那段照它轉）
  let langs = [];         // 最近一塊音訊帶的 languages
  let utt = 1;            // 進行中語段的編號（行程內遞增）
  let firstSent = null;   // 進行中語段第一塊／最後一塊語音的 sentAt
  let lastSent = null;
  let attempt = 0;
  let sawInterim = false; // 這個會話送過 interim:true
  let sawVod = false;     // 這個會話送過 vod:true
  let curSeg = null;      // 目前緩衝屬於第幾段（音訊帶 seg 才有）
  let hant = false;       // 最近一塊音訊有沒有帶 hant:true
  const hantField = (text) => (hant && text.includes('HANS')
    ? { hantRetry: text.includes('HANSKEEP') ? 'kept' : text.includes('HANSBAD') ? 'yes' : 'used' } : {});
  let firstPos = null;    // 進行中語段第一塊語音的 seq
  let lastPos = null;     // 進行中語段最後一塊語音 [seq, ms]
  let endPos = null;      // 最後一塊音訊的結尾 [seq, ms]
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
      // Haas：不做語言辨識（一律 ja、機率 1）、不看語言提示與頻道語言清單、不重轉；只有它的結果帶 engine
      out({ type: 'result', session, seq, text, language: 'ja', languageProbability: 1, hint: null,
        detectedLanguage: 'ja', detectedProbability: 1, redetected: false, audioMs, whisperMs: 5, engine: 'haas', device: 'haas' });
      return;
    }
    if (mode === 'degrade' && transcribed === 1 && curDevice === 'cuda') { curDevice = 'cpu'; out({ type: 'device', device: 'cpu', computeType: 'int8' }); }
    // 語言：音訊帶了 language 就照它（機率 1）；否則「偵測」：文字以 EN: 開頭是 en、其他 ja，含 LOWP 時機率 0.3、否則 0.95
    const language = forcedLang || (text.startsWith('EN:') ? 'en' : 'ja');
    const languageProbability = forcedLang ? 1 : (text.includes('LOWP') ? 0.3 : 0.95);
    // 0.11.2 重轉（簡化版）：沒指定語言、有 languages、偵測語言不在清單內且低信心 → 改用清單第一個
    const re = !forcedLang && langs.length && !langs.includes(language) && languageProbability < 0.8 ? langs[0] : null;
    out({ type: 'result', session, seq, text, language: re || language, languageProbability: re ? 1 : languageProbability, hint: re || forcedLang,
      detectedLanguage: language, detectedProbability: languageProbability, redetected: !!re, audioMs, whisperMs: 5, device: curDevice, ...hantField(text) });
  }

  for (;;) {
    const msg = await next();
    if (msg.type === 'eof' || msg.type === 'shutdown') {
      if (env.FAKE_WHISPER_IGNORE_SHUTDOWN === '1') { setInterval(() => {}, 1000); await new Promise(() => {}); } // 卡住不結束（測關機期限；最多活 MAX_LIFE_MS）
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
    if (mode === 'hang-audio') { setInterval(() => {}, 1000); await new Promise(() => {}); } // 收到音訊就卡住（不 ack、不送 transcribing）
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
      if (curSeg !== null && msg.seg !== curSeg && speechMs > 0) await transcribe(session, seq);   // 換段先切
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
      const end = raw.indexOf(0x7c, 7); // '|'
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
