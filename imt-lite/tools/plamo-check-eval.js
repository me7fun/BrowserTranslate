'use strict';
// PLaMo 譯文檢查的真模型把關（開發用；plans/imt-lite-plamo-quality.md「主對話審閱後的處置」：合入前用真的本機模型跑固定語料，
// 被判壞的每一筆人工看過，沒有誤判才算過）。
//
// 用法：node tools/plamo-check-eval.js --corpus <語料.jsonl> --out <結果.json> [--mode check|context] [--size 2b|8b]
//   語料：每行一筆 JSON { src, srcLang, tgtLang, kind }（另可帶 cat：分類標籤，原樣寫進結果）；tgtLang 是設定裡的目標語言（zh-TW、zh-CN、en、ja、ko）；
//     kind＝live（直播字幕：套內建直播詞彙表、輸出上限 256、檢查帶 srcLang）或其他（網頁、反白等：不套內建詞彙表、
//     輸出上限照原文長度、檢查不帶 srcLang——和伺服器各功能的呼叫一致）。
//     --mode context 另要 seq（同一組連續句的組名）：同一組依序翻，比較「舊的取上下文法（最後 2 句、合計 ≤ 400 字）」與
//     「pickContext（拿掉照抄與近似重複）」兩種提示下的譯文。兩種都照推論層的規則：帶上下文判壞就不帶上下文重翻一次，
//     只有通過檢查的句子才進上下文。舊取法另跑第二次（control），量同一個提示因提示快取狀態不同而輸出不同的雜訊。
//   --size：模型大小（預設 2b）。執行檔與模型照伺服器的預設位置找（live-plamo.js 的 resolvePlamoPaths；不讀使用者的 config.json）。
// llama-server 由 live-plamo.js 的管理器啟動（同樣的啟動參數、127.0.0.1 的隨機空埠），提示與推論參數用同一份程式
// （buildPlamoPrompt、completionBody、parseCompletion），檢查用 plamo-check.js。跑完（含出錯、Ctrl+C）一定關掉自己啟動的行程。
// 結果檔含原文與譯文（給人工判讀用）；不進 git。主控台只印進度與統計。

const fs = require('node:fs');
const path = require('node:path');

const lp = require('../live-plamo');
const { checkTranslation, pickContext } = require('../plamo-check');
const { nPredictFor, CALLER_LIMITS } = require('../plamo-translate');
const { defaultConfig, deepMerge } = require('../config');

const REQUEST_TIMEOUT_MS = 60000;
const LOAD_TIMEOUT_MS = 180000;
const LIVE_CONTEXT = Object.freeze({ maxItems: lp.DEFAULT_LIMITS.contextSize, maxChars: lp.DEFAULT_LIMITS.maxContextChars });

function parseArgs(argv) {
  const o = { mode: 'check', size: '2b' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--corpus') { o.corpus = v; i++; }
    else if (a === '--out') { o.out = v; i++; }
    else if (a === '--mode') { o.mode = v; i++; }
    else if (a === '--size') { o.size = v; i++; }
    else throw new Error(`不認得的參數：${a}`);
  }
  if (!o.corpus || !o.out) throw new Error('要給 --corpus <語料.jsonl> 與 --out <結果.json>');
  if (!['check', 'context'].includes(o.mode)) throw new Error('--mode 只能是 check 或 context');
  if (!Object.prototype.hasOwnProperty.call(lp.PLAMO_MODEL_FILES, o.size)) throw new Error('--size 只能是 2b 或 8b');
  return o;
}

function readCorpus(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
    const x = JSON.parse(l);
    if (typeof x.src !== 'string' || !x.src.trim()) throw new Error(`第 ${i + 1} 行沒有 src`);
    if (!lp.PLAMO_TARGETS[x.tgtLang]) throw new Error(`第 ${i + 1} 行的 tgtLang 不支援：${x.tgtLang}`);
    return { src: x.src, srcLang: typeof x.srcLang === 'string' ? x.srcLang : null, tgtLang: x.tgtLang, kind: x.kind || 'web', seq: x.seq, cat: x.cat };
  });
}

const verdictOf = (c) => (c.ok ? (c.watch ? `watch:${c.watch}` : 'ok') : c.reason === 'garbage' ? `garbage:${c.detail}` : c.reason);

// 一筆的推論參數（和伺服器各功能一致）
function paramsOf(item) {
  const live = item.kind === 'live';
  return {
    lang: lp.PLAMO_TARGETS[item.tgtLang],
    glossary: lp.matchGlossary(item.src, { targetLang: item.tgtLang, builtin: live }),
    nPredict: live ? lp.DEFAULT_LIMITS.nPredict : nPredictFor(item.src.length, CALLER_LIMITS.webpage.maxNPredict),
    srcLang: live ? item.srcLang : null,
  };
}

async function main(argv = process.argv.slice(2), out = console) {
  let o;
  try { o = parseArgs(argv); } catch (e) { out.error(e.message); return 2; }
  const corpus = readCorpus(o.corpus);
  const cfg = deepMerge(defaultConfig(), { plamo: { size: o.size } });
  const avail = lp.plamoAvailability(cfg);
  if (!avail.serverFound || !avail.modelFound) { out.error(`找不到 llama-server（${avail.serverFound}）或模型（${avail.modelFound}）`); return 1; }
  const quiet = { info: () => {}, warn: () => {} };
  const m = lp.createPlamoManager({ getConfig: () => cfg, log: quiet, limits: { loadTimeoutMs: LOAD_TIMEOUT_MS } });
  let pid = null;
  const shutdown = async () => { await m.close(10000); };
  const onSig = () => { shutdown().finally(() => process.exit(130)); };
  process.once('SIGINT', onSig);
  try {
    m.ensureStarted({ userInitiated: true });
    const until = Date.now() + LOAD_TIMEOUT_MS + 5000;
    while (m.getStatus().state !== 'ready') {
      const st = m.getStatus();
      if (st.state === 'error') throw new Error(`llama-server 啟動失敗：${st.errorCode}`);
      if (Date.now() > until) throw new Error('llama-server 載入逾時');
      await new Promise((r) => setTimeout(r, 200));
    }
    pid = m._pid();
    const port = m._port();
    out.log(`llama-server 就緒（pid ${pid}、埠 ${port}、模型 ${o.size}、loadMs ${m.getStatus().loadMs}）`);
    const complete = async (prompt, nPredict) => {
      const t0 = Date.now();
      const r = await lp.requestJson({ port, method: 'POST', pathname: '/completion', timeoutMs: REQUEST_TIMEOUT_MS, body: lp.completionBody(prompt, nPredict) });
      return { ...lp.parseCompletion(r), ms: Date.now() - t0 };
    };
    // 一筆＝推論層的一次 infer：判壞而且有帶上下文 → 不帶上下文再一次
    const infer = async (item, history) => {
      const p = paramsOf(item);
      const run = async (h) => {
        const r = await complete(lp.buildPlamoPrompt({ text: item.src, lang: p.lang, history: h, glossary: p.glossary }), p.nPredict);
        if (!r.ok) return { dst: null, code: r.code, verdict: r.code, ms: r.ms };
        const c = checkTranslation({ src: item.src, dst: r.dst, lang: p.lang, srcLang: p.srcLang, glossary: p.glossary });
        return { dst: r.dst, verdict: verdictOf(c), ok: c.ok, ms: r.ms };
      };
      const first = await run(history);
      if (first.ok || history.length === 0 || first.dst === null) return { ...first, history: history.length };
      const retry = await run([]);
      return { ...retry, history: history.length, firstDst: first.dst, firstVerdict: first.verdict, retried: true };
    };
    const result = { mode: o.mode, size: o.size, count: corpus.length, startedAt: new Date().toISOString() };
    if (o.mode === 'check') {
      const items = [];
      for (let i = 0; i < corpus.length; i++) {
        const it = corpus[i];
        const r = await infer(it, []);
        items.push({ i, cat: it.cat, kind: it.kind, srcLang: it.srcLang, tgtLang: it.tgtLang, src: it.src, dst: r.dst, verdict: r.verdict, ms: r.ms });
        if ((i + 1) % 20 === 0) out.log(`  ${i + 1}/${corpus.length}`);
      }
      const byVerdict = {};
      for (const x of items) byVerdict[x.verdict] = (byVerdict[x.verdict] || 0) + 1;
      result.summary = { byVerdict, flagged: items.filter((x) => !['ok', 'watch:copy-latin'].includes(x.verdict)).length };
      result.items = items;
      out.log(`統計：${JSON.stringify(result.summary)}`);
    } else {
      const groups = new Map();
      for (const it of corpus) { const g = String(it.seq ?? ''); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); }
      const rows = [];
      for (const [seq, list] of groups) {
        // control：舊取法再跑一次（同一個提示也可能因 llama-server 的提示快取狀態不同而輸出不同；拿它量這種雜訊）
        for (const variant of ['before', 'after', 'control']) {
          let recent = [];
          for (let k = 0; k < list.length; k++) {
            const it = list[k];
            const history = variant !== 'after'
              ? (() => { const h = recent.slice(-LIVE_CONTEXT.maxItems); while (h.length && h.reduce((n, x) => n + x.src.length + x.dst.length, 0) > LIVE_CONTEXT.maxChars) h.shift(); return h; })()
              : pickContext(recent, it.src, LIVE_CONTEXT);
            const r = await infer(it, history);
            if (variant === 'before') rows.push({ seq, k, src: it.src, before: r.dst, beforeVerdict: r.verdict, beforeHistory: r.history });
            else if (variant === 'after') Object.assign(rows.find((x) => x.seq === seq && x.k === k), { after: r.dst, afterVerdict: r.verdict, afterHistory: r.history });
            else Object.assign(rows.find((x) => x.seq === seq && x.k === k), { control: r.dst });
            if (r.ok) { recent.push({ src: it.src, dst: r.dst }); recent = recent.slice(-LIVE_CONTEXT.maxItems); }
          }
        }
        out.log(`  組 ${seq}：${list.length} 句`);
      }
      result.rows = rows;
      result.summary = {
        sentences: rows.length,
        different: rows.filter((x) => x.before !== x.after).length,
        filtered: rows.filter((x) => x.beforeHistory !== x.afterHistory).length,
        differentWhenFiltered: rows.filter((x) => x.beforeHistory !== x.afterHistory && x.before !== x.after).length,
        noise: rows.filter((x) => x.before !== x.control).length,   // 舊取法跑兩次就不同的句數
      };
      out.log(`統計：${JSON.stringify(result.summary)}`);
    }
    fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    fs.writeFileSync(o.out, `${JSON.stringify(result, null, 2)}\n`);
    out.log(`結果寫到 ${path.basename(o.out)}`);
    return 0;
  } finally {
    process.removeListener('SIGINT', onSig);
    await shutdown();
    if (pid) {
      let alive = true;
      try { process.kill(pid, 0); } catch { alive = false; }
      out.log(`llama-server（pid ${pid}）${alive ? '還在（請手動確認）' : '已結束'}`);
    }
  }
}

module.exports = { parseArgs, readCorpus, paramsOf, main };

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(`失敗：${e.message}`); process.exitCode = 1; });
}
