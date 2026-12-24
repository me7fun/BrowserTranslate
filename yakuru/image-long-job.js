'use strict';
// 長圖的讀圖步驟：等名額切段、排隊讀各段、合併、寫一次文字框快取（plans/yakuru-image-long.md「接進 image.js」）。

const { setTimeout: sleep } = require('node:timers/promises');

const { ts, formatUsage } = require('./subtitles');
const { defaultSplitter, readParts, mergeParts } = require('./image-long');

const QUEUE_RETRY_MS = 200;
const NO_HISTORY = Object.freeze({ add() {} });

const withCode = (code, more) => Object.assign(new Error(code), { code, ...more });

function usableLongCache(cached, { width, height }) {
  if (!cached || cached.width !== width || cached.height !== height) return null;
  const { missed } = cached.raw;
  return Number.isInteger(missed) && missed > 0 ? { ...cached, missed } : cached;
}

function startLongRead(ctx, rec, { desc, timing, stopped, kit }) {
  const { req, model, header: { width, height, mediaType }, cache, log, claudeOptions, state } = ctx;
  const { signal } = rec.ctl;
  const start = Date.now();
  const tagOf = (d) => `task=${kit.task} model=${model} urlHost=${d.host} bytes=${d.bytes} dims=${d.dims}`;

  async function splitImage() {
    const slot = state.render.acquire();
    signal.addEventListener('abort', () => slot.cancel(stopped()), { once: true });
    const release = await slot.promise;
    const splitStart = Date.now();
    try {
      if (signal.aborted) throw stopped();
      const parts = await defaultSplitter().split({
        buffer: ctx.buffer, mediaType, width, height, signal, track: claudeOptions.track, blocked: ctx.maintenance || undefined,
      });
      log.info(`[yakuru] ${ts()} 長圖切段 ${tagOf(desc)} parts=${parts.length} hardCuts=${parts.filter((p) => p.hardBottom).length} durationMs=${Date.now() - splitStart} result=ok`);
      return parts;
    } catch (err) {
      throw signal.aborted ? stopped() : err;
    } finally {
      release();
    }
  }

  async function readAll(parts) {
    const readStart = Date.now();
    const halt = new AbortController();
    const onStop = () => halt.abort();
    let deadline = null;
    let timer = null;
    const whyHalted = () => (signal.aborted || !halt.signal.aborted ? stopped() : withCode('TIMEOUT'));
    const runClaude = (opts) => {
      if (deadline === null) {
        timing.queueMs = Date.now() - readStart;
        deadline = Date.now() + ctx.timeoutMs;
        timer = setTimeout(() => halt.abort(), ctx.timeoutMs);
      }
      return ctx.runClaude({ ...opts, timeoutMs: Math.max(1, deadline - Date.now()) });
    };
    const partCtx = { ...ctx, runClaude, history: NO_HISTORY };

    async function readPart({ index, buffer, mediaType: partType, width: w, height: h, signal: partSignal }) {
      const size = { width: w, height: h };
      const partDesc = { ...desc, bytes: buffer.length, dims: `${w}x${h}` };
      const request = {
        desc: partDesc, timing: {}, stopped: whyHalted,
        prompt: kit.buildImagePrompt({ ...size, targetLang: req.targetLang }),
        systemPrompt: kit.loadSystemPrompt(),
        image: () => ({ mediaType: partType, base64: buffer.toString('base64') }),
        validate: (data) => { kit.decodeImageOutput(data, size, req.targetLang); },
        finish: async (res, partStart) => {
          let out;
          try { out = kit.decodeImageOutput(res.data, size, req.targetLang); } catch { throw withCode('SCHEMA_MISMATCH', { retried: res.retried }); }
          log.info(`[yakuru] ${ts()} 翻譯結束 ${tagOf(partDesc)} part=${index + 1}/${parts.length} blocks=${out.blocks.length} kept=${out.keep.length} dropped=${out.dropped} truncated=${out.truncated} durationMs=${Date.now() - partStart} result=ok retried=${res.retried}${formatUsage(res.rawEnvelope)}`);
          return { ...out, retried: res.retried };
        },
      };
      for (;;) {
        const job = kit.enqueueClaude(partCtx, { ctl: { signal: partSignal } }, request);
        const leaveQueue = () => job.cancel();
        partSignal.addEventListener('abort', leaveQueue, { once: true });
        try {
          return await job.promise;
        } catch (err) {
          if (index === 0 || err.code !== 'QUEUE_FULL') throw err;
        } finally {
          partSignal.removeEventListener('abort', leaveQueue);
        }
        await sleep(QUEUE_RETRY_MS, undefined, { signal: partSignal });
      }
    }

    if (signal.aborted) throw stopped();
    signal.addEventListener('abort', onStop, { once: true });
    try {
      return await readParts(parts, readPart, { signal: halt.signal });
    } catch (err) {
      throw err.code === 'CANCELLED' ? whyHalted() : err;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onStop);
      if (deadline !== null) timing.claudeMs = Date.now() - readStart - timing.queueMs;
    }
  }

  async function mergeAndCache(parts, reads) {
    if (signal.aborted) throw stopped();
    const { blocks, keep, missed } = mergeParts(parts.map((part, i) => ({ ...part, blocks: reads[i].blocks, keep: reads[i].keep })), { width, height, ...kit.limits });
    const retried = reads.some((r) => r.retried);
    if (reads.some((r) => r.dropped > 0 || r.truncated > 0)) return { result: { blocks, keep, missed, partial: true }, retried };
    const data = { width, height, blocks, keep, ...(missed > 0 ? { missed } : {}) };
    try {
      await cache.set(ctx.blocksKey, { task: kit.task, model, promptVersion: kit.promptVersion, data });
    } catch (e) {
      log.warn(`[yakuru] ${ts()} 警告：寫入圖片翻譯快取失敗（${(e && e.code) || (e && e.name) || 'ERROR'}）`);
    }
    return { result: { blocks, keep, missed }, retried };
  }

  async function run() {
    try {
      if (state.closed) throw stopped();
      const parts = await splitImage();
      return await mergeAndCache(parts, await readAll(parts));
    } catch (err) {
      const pub = kit.publicError(signal.aborted && !state.closed ? stopped() : err, log);
      if (pub.code !== 'CANCELLED') {
        ctx.history.add({ task: kit.task, model, count: 0, durationMs: Date.now() - start, cached: false, retried: pub.retried, ok: false, error: kit.errorInfo(pub) });
        kit.markRecorded(pub);
      }
      throw pub;
    }
  }

  return { promise: run(), cancel: () => { rec.ctl.abort(); return true; } };
}

module.exports = { usableLongCache, startLongRead };
